import { specialtyOffers } from './specialtyDispatch';
import { planAutomaticHandover } from './automaticHandover';
import { handoverTargets } from './handoverPolicy';
import { guardedCall as onCall } from './guards';
import { createHash } from 'node:crypto';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  distanceMeters,
  identifier,
  objectValue,
  parseBystanderReport,
  parseCreateIncident,
} from './reportValidation';
import { dispatchBounds } from './dispatchBounds';
import { offerPendingIncidents } from './pendingDispatch';
import { queuePush } from './pushJobs';
import {
  IncidentCreateFlight,
  IncidentCreateBusy,
  IncidentCreateConflict,
} from './incidentCreateFlight';
import { nextCardRequests } from './cardRequestBudget';
import { isArrivedAutoCompleteDue, writeAutoCompletedIncident } from './arrivedAutoComplete';

const incidentCreates = new IncidentCreateFlight();

const makeId = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 40);
function validate<T>(parser: (input: unknown) => T, input: unknown): T {
  try {
    return parser(input);
  } catch (error) {
    throw new HttpsError(
      'invalid-argument',
      error instanceof Error ? error.message : 'Invalid request',
    );
  }
}
function requiredUid(auth: { uid: string } | undefined): string {
  if (!auth) throw new HttpsError('unauthenticated', 'A reporter or volunteer session is required');
  return auth.uid;
}
function incidentInput(input: unknown) {
  return identifier(objectValue(input, ['incidentId']).incidentId);
}

export const createIncident = onCall('createIncident', async (request) => {
  const uid = requiredUid(request.auth);
  const data = validate(parseCreateIncident, request.data);
  const db = getFirestore();
  const id = makeId(`${uid}:${data.requestId}`);
  const incidentRef = db.doc(`incidents/${id}`);
  const receiptRef = db.doc(`reporters/${uid}/requestReceipts/${makeId(data.requestId)}`);
  const fingerprint = makeId(JSON.stringify(data));
  return incidentCreates
    .run(`${uid}:${data.requestId}`, fingerprint, () =>
      db.runTransaction(async (tx) => {
        const receipt = await tx.get(receiptRef);
        if (receipt.exists) {
          if (receipt.data()!.fingerprint !== fingerprint)
            throw new HttpsError('invalid-argument', 'Request ID already used');
          const recorded = await tx.get(db.doc(`incidents/${receipt.data()!.incidentId}`));
          if (!recorded.exists) throw new HttpsError('internal', 'Request receipt has no incident');
          const value = recorded.data()!;
          return {
            incidentId: recorded.id,
            status:
              value.status === 'dispatching' && value.offerExpiresAt.toMillis() <= Date.now()
                ? 'expired'
                : value.status,
            invitedCount: value.invitedVolunteerIds.length,
          };
        }
        const existing = await tx.get(incidentRef);
        if (existing.exists) {
          if (existing.data()?.requestFingerprint !== fingerprint)
            throw new HttpsError('invalid-argument', 'Request ID already used');
          const value = existing.data()!;
          const status =
            value.status === 'dispatching' && value.offerExpiresAt.toMillis() <= Date.now()
              ? 'expired'
              : value.status;
          tx.create(receiptRef, { incidentId: id, fingerprint });
          return { incidentId: id, status, invitedCount: value.invitedVolunteerIds.length };
        }
        const cardRef = db.doc(`cards/${data.cardId}`);
        const card = await tx.get(cardRef);
        if (
          !card.exists ||
          card.data()?.active !== true ||
          typeof card.data()?.patientId !== 'string'
        ) {
          throw new HttpsError('not-found', 'Thẻ không tồn tại hoặc đã bị thu hồi.');
        }
        const patient = await tx.get(db.doc(`patients/${card.data()!.patientId}`));
        if (!patient.exists)
          throw new HttpsError('failed-precondition', 'Thẻ chưa có hồ sơ hợp lệ.');
        const now = Date.now();
        let expired: { id: string; reporterUid: string; invitedVolunteerIds: string[] } | undefined;
        let autoCompleteActive:
          | {
              id: string;
              value: FirebaseFirestore.DocumentData;
              volunteerActiveIncidentId?: string | null;
            }
          | undefined;
        if (card.data()?.activeIncidentId) {
          const active = await tx.get(db.doc(`incidents/${card.data()!.activeIncidentId}`));
          if (
            active.exists &&
            ['dispatching', 'accepted', 'arrived'].includes(active.data()!.status)
          ) {
            if (
              active.data()!.status === 'dispatching' &&
              active.data()!.offerExpiresAt.toMillis() <= now
            ) {
              expired = {
                id: active.id,
                reporterUid: active.data()!.reporterUid,
                invitedVolunteerIds: active.data()!.invitedVolunteerIds,
              };
            } else if (isArrivedAutoCompleteDue(active.data(), now)) {
              const prevVolunteer = active.data()!.acceptedBy
                ? await tx.get(db.doc(`volunteers/${active.data()!.acceptedBy}`))
                : null;
              autoCompleteActive = {
                id: active.id,
                value: active.data()!,
                volunteerActiveIncidentId: prevVolunteer?.data()?.activeIncidentId ?? null,
              };
            } else if (active.data()!.reporterUid === uid) {
              tx.create(receiptRef, { incidentId: active.id, fingerprint });
              return {
                incidentId: active.id,
                status: active.data()!.status,
                invitedCount: active.data()!.invitedVolunteerIds.length,
              };
            } else
              throw new HttpsError(
                'already-exists',
                'Thẻ này đang có một yêu cầu hỗ trợ. Không tạo thêm ca trùng.',
              );
          }
        }
        const recentRequestTimesMs = nextCardRequests(card.data()?.recentRequestTimesMs, now);
        if (!recentRequestTimesMs)
          throw new HttpsError(
            'resource-exhausted',
            'Thẻ đã đạt giới hạn yêu cầu trong giờ. Tìm hỗ trợ trực tiếp nếu cần gấp.',
            { reason: 'card-request-budget' },
          );
        // Query the local area and fresh timestamps before the cap, not the first IDs globally.
        const windows = dispatchBounds(data.location);
        const pages = await Promise.all(
          windows.map((window) =>
            tx.get(
              db
                .collection('volunteers')
                .where('verificationStatus', '==', 'approved')
                .where('isAvailable', '==', true)
                .where('location.latitude', '>=', window.south)
                .where('location.latitude', '<=', window.north)
                .where('location.longitude', '>=', window.west)
                .where('location.longitude', '<=', window.east)
                .where('lastSeenAt', '>=', Timestamp.fromMillis(now - 300000))
                .where('lastSeenAt', '<=', Timestamp.fromMillis(now + 60000))
                .orderBy('location.latitude')
                .orderBy('location.longitude')
                .orderBy('lastSeenAt')
                .limit(1001),
            ),
          ),
        );
        const candidates = [
          ...new Map(pages.flatMap((page) => page.docs).map((item) => [item.id, item])).values(),
        ];
        if (candidates.length > 1000)
          throw new HttpsError('resource-exhausted', 'Dispatch capacity exceeded', {
            reason: 'dispatch-capacity',
          });
        const selected = candidates
          .flatMap((doc) => {
            const volunteer = doc.data();
            const location = volunteer.location;
            if (
              doc.id === patient.id ||
              volunteer.activeIncidentId ||
              !location ||
              typeof location.latitude !== 'number' ||
              typeof location.longitude !== 'number' ||
              !Number.isFinite(location.latitude) ||
              !Number.isFinite(location.longitude) ||
              Math.abs(location.latitude) > 85 ||
              Math.abs(location.longitude) > 180 ||
              typeof volunteer.lastSeenAt?.toMillis !== 'function' ||
              now - volunteer.lastSeenAt.toMillis() > 300000 ||
              volunteer.lastSeenAt.toMillis() > now + 60000
            )
              return [];
            const distance = distanceMeters(data.location, location);
            return distance <= 5000 ? [{ uid: doc.id, distance }] : [];
          })
          .sort((a, b) => a.distance - b.distance)
          .slice(0, 5);
        const invitedVolunteerIds = selected.map((item) => item.uid);
        const createdAt = Timestamp.fromMillis(now);
        const offerExpiresAt = Timestamp.fromMillis(now + 10 * 60 * 1000);
        if (expired) {
          tx.update(db.doc(`incidents/${expired.id}`), {
            status: 'expired',
            closedAt: createdAt,
            purgeAfter: Timestamp.fromMillis(now + 86400000),
            historyPurgeAfter: Timestamp.fromMillis(now + 30 * 86400000),
          });
          tx.update(db.doc(`reporters/${expired.reporterUid}/incidentStatuses/${expired.id}`), {
            status: 'expired',
          });
          tx.set(
            db.doc(`patients/${patient.id}/incidentStatuses/${expired.id}`),
            { status: 'expired' },
            { merge: true },
          );
          for (const recipient of expired.invitedVolunteerIds)
            tx.update(db.doc(`volunteers/${recipient}/alerts/${expired.id}`), {
              status: 'expired',
            });
        }
        if (autoCompleteActive) {
          writeAutoCompletedIncident(tx, db, autoCompleteActive.id, autoCompleteActive.value, now, {
            cardActiveIncidentId: card.data()?.activeIncidentId,
            volunteerActiveIncidentId: autoCompleteActive.volunteerActiveIncidentId,
            clearVolunteerAvailability: true,
          });
        }
        const patientClinical = {
          medicalConditions: patient.data()!.medicalConditions ?? [],
          allergies: patient.data()!.allergies ?? [],
        };
        tx.create(incidentRef, {
          reporterUid: uid,
          cardId: data.cardId,
          patientId: patient.id,
          status: 'dispatching',
          acceptedBy: null,
          participantUids: [],
          invitedVolunteerIds,
          createdAt,
          offerExpiresAt,
          reportRevision: 0,
          requestFingerprint: fingerprint,
          patientClinical,
        });
        tx.create(incidentRef.collection('private').doc('history'), {
          consented: true,
          fullName: patient.data()!.fullName,
          medicalConditions: patientClinical.medicalConditions,
          allergies: patientClinical.allergies,
          answers: null,
          reporterPresence:
            data.locationSource === 'patient_pin' ? 'left_scene' : 'with_patient',
          capturedAt: createdAt,
        });
        tx.create(receiptRef, { incidentId: id, fingerprint });
        tx.create(db.doc(`patients/${patient.id}/incidentStatuses/${id}`), {
          status: 'dispatching',
          createdAt,
          invitedCount: selected.length,
        });
        tx.create(incidentRef.collection('private').doc('location'), data.location);
        tx.create(incidentRef.collection('private').doc('destination'), {
          source: data.locationSource ?? 'reporter_gps',
          address: data.patientAddress ?? '',
          confirmedAt: createdAt,
        });
        tx.set(cardRef, { activeIncidentId: id, recentRequestTimesMs }, { merge: true });
        tx.create(db.doc(`reporters/${uid}/incidentStatuses/${id}`), {
          status: 'dispatching',
          createdAt,
          offerExpiresAt,
          reportRevision: 0,
          reportSubmitted: false,
          invitedCount: selected.length,
        });
        for (const candidate of selected) {
          queuePush(tx, db, candidate.uid, id, 'request', 0, offerExpiresAt);
          tx.create(db.doc(`volunteers/${candidate.uid}/alerts/${id}`), {
            incidentId: id,
            status: 'offered',
            distanceMeters: Math.round(candidate.distance),
            createdAt,
            offerExpiresAt,
            reportRevision: 0,
            answers: null,
            patientClinical,
          });
        }
        return { incidentId: id, status: 'dispatching', invitedCount: selected.length };
      }),
    )
    .catch((error) => {
      if (error instanceof IncidentCreateConflict)
        throw new HttpsError('invalid-argument', 'Request ID already used');
      if (error instanceof IncidentCreateBusy)
        throw new HttpsError('resource-exhausted', 'Máy chủ đang bận. Thử lại với cùng yêu cầu.', {
          reason: 'create-busy',
        });
      throw error;
    });
});

export const submitBystanderReport = onCall('submitBystanderReport', async (request) => {
  const uid = requiredUid(request.auth);
  const data = validate(parseBystanderReport, request.data);
  const db = getFirestore();
  const ref = db.doc(`incidents/${data.incidentId}`);
  const event = ref.collection('reportEvents').doc(makeId(`${uid}:${data.submissionId}`));
  const fingerprint = makeId(JSON.stringify(data));
  return db.runTransaction(async (tx) => {
    const incident = await tx.get(ref);
    if (!incident.exists || incident.data()?.reporterUid !== uid)
      throw new HttpsError('permission-denied', 'Phiên này không sở hữu yêu cầu.');
    const prior = await tx.get(event);
    if (prior.exists) {
      if (prior.data()?.fingerprint !== fingerprint)
        throw new HttpsError('invalid-argument', 'Submission ID already used');
      return { received: true, revision: prior.data()!.revision };
    }
    if (!['dispatching', 'accepted', 'arrived'].includes(incident.data()!.status))
      throw new HttpsError('failed-precondition', 'Ca đã đóng, không nhận bổ sung.');
    if (
      incident.data()!.status === 'dispatching' &&
      incident.data()!.offerExpiresAt.toMillis() <= Date.now()
    )
      throw new HttpsError('failed-precondition', 'Lời mời đã hết hạn.');
    if (
      data.expectedRevision !== undefined &&
      data.expectedRevision !== Number(incident.data()!.reportRevision || 0)
    )
      throw new HttpsError(
        'failed-precondition',
        'Thông tin đã được cập nhật ở nơi khác. Tải lại trước khi gửi.',
        { reason: 'report-conflict' },
      );
    const historySnapshot = await tx.get(ref.collection('private').doc('history'));
    const additions = await specialtyOffers(
      tx,
      db,
      incident.data()!,
      data.incidentId,
      data.answers,
    );
    const revision = Number(incident.data()!.reportRevision ?? 0) + 1;
    const updatedAt = FieldValue.serverTimestamp();
    // Merge preserves the optional meeting note and presence when an older APK submits the original payload.
    tx.set(
      ref.collection('private').doc('reporter'),
      {
        phone: data.phone,
        answers: data.answers,
        revision,
        updatedAt,
        ...(data.meetingNote !== undefined ? { meetingNote: data.meetingNote } : {}),
        ...(data.reporterPresence !== undefined
          ? { reporterPresence: data.reporterPresence }
          : {}),
      },
      {
        mergeFields: [
          'phone',
          'answers',
          'revision',
          'updatedAt',
          ...(data.meetingNote !== undefined ? ['meetingNote'] : []),
          ...(data.reporterPresence !== undefined ? ['reporterPresence'] : []),
        ],
      },
    );
    const invited = [
      ...new Set([...incident.data()!.invitedVolunteerIds, ...additions.people.map((p) => p.uid)]),
    ];
    tx.update(ref, {
      reportRevision: revision,
      suggestedSpecialties: additions.needs,
      invitedVolunteerIds: invited,
    });
    for (const person of additions.people) {
      tx.create(db.doc(`volunteers/${person.uid}/alerts/${data.incidentId}`), {
        incidentId: data.incidentId,
        status: 'offered',
        createdAt: incident.data()!.createdAt,
        offerExpiresAt: incident.data()!.offerExpiresAt,
        distanceMeters: Math.round(person.distance),
        reportRevision: revision,
        answers: data.answers,
        patientClinical: incident.data()!.patientClinical ?? null,
      });
    }
    if (additions.people.length) {
      tx.set(
        db.doc(`patients/${incident.data()!.patientId}/incidentStatuses/${data.incidentId}`),
        { invitedCount: invited.length },
        { merge: true },
      );
      tx.update(db.doc(`reporters/${uid}/incidentStatuses/${data.incidentId}`), {
        invitedCount: invited.length,
      });
    }
    if (historySnapshot.data()?.consented === true)
      tx.update(ref.collection('private').doc('history'), {
        answers: data.answers,
        ...(data.reporterPresence !== undefined
          ? { reporterPresence: data.reporterPresence }
          : {}),
      });
    tx.create(event, { revision, fingerprint, createdAt: updatedAt });
    tx.update(db.doc(`reporters/${uid}/incidentStatuses/${data.incidentId}`), {
      reportRevision: revision,
      reportSubmitted: true,
    });
    // Observations go to offered volunteers; the optional phone stays private until assignment.
    const pending =
      incident.data()!.handover?.expiresAt?.toMillis() > Date.now()
        ? incident.data()!.handover
        : null;
    const recipients: string[] = incident.data()!.acceptedBy
      ? [
          ...new Set([
            incident.data()!.acceptedBy as string,
            ...(pending ? [pending.targetUid as string] : []),
          ]),
        ]
      : invited.filter(
          (recipient: string) => !(incident.data()!.declinedVolunteerIds || []).includes(recipient),
        );
    for (const volunteerUid of recipients) {
      queuePush(
        tx,
        db,
        volunteerUid,
        data.incidentId,
        additions.people.some((person) => person.uid === volunteerUid) ? 'request' : 'update',
        revision,
        pending?.targetUid === volunteerUid
          ? pending.expiresAt
          : incident.data()!.acceptedBy
            ? Timestamp.fromMillis(Date.now() + 120000)
            : incident.data()!.offerExpiresAt,
        undefined,
        pending?.targetUid === volunteerUid ? pending.id : undefined,
      );
      tx.set(
        db.doc(`volunteers/${volunteerUid}/alerts/${data.incidentId}`),
        {
          reportRevision: revision,
          answers: data.answers,
          reportUpdatedAt: updatedAt,
        },
        { merge: true },
      );
    }
    return { received: true, revision };
  });
});

export const declineIncident = onCall('declineIncident', async (request) => {
  const uid = requiredUid(request.auth),
    id = validate(incidentInput, request.data),
    db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`incidents/${id}`),
      alertRef = db.doc(`volunteers/${uid}/alerts/${id}`);
    const [incident, alert, volunteer] = await tx.getAll(
      ref,
      alertRef,
      db.doc(`volunteers/${uid}`),
    );
    if (
      volunteer.data()?.verificationStatus !== 'approved' ||
      !alert.exists ||
      !incident.data()?.invitedVolunteerIds?.includes(uid)
    )
      throw new HttpsError('permission-denied', 'Không có lời mời của bạn.');
    if (alert.data()?.status === 'declined') return { declined: true };
    if (
      incident.data()?.acceptedBy === uid ||
      incident.data()?.status !== 'dispatching' ||
      alert.data()?.status !== 'offered' ||
      alert.data()?.offerKind === 'handover'
    )
      throw new HttpsError(
        'failed-precondition',
        'Lời mời đã thay đổi; không thể từ chối ca đang phụ trách.',
      );
    tx.update(alertRef, { status: 'declined', declinedAt: FieldValue.serverTimestamp() });
    tx.update(ref, { declinedVolunteerIds: FieldValue.arrayUnion(uid) });
    tx.create(db.collection('auditLogs').doc(), {
      actorUid: uid,
      action: 'incident-invitation-declined',
      incidentId: id,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { declined: true };
  });
});

export const acceptIncident = onCall('acceptIncident', async (request) => {
  const uid = requiredUid(request.auth);
  const id = validate(incidentInput, request.data);
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`incidents/${id}`);
    const incident = await tx.get(ref);
    const volunteerRef = db.doc(`volunteers/${uid}`);
    const volunteer = await tx.get(volunteerRef);
    const alert = await tx.get(db.doc(`volunteers/${uid}/alerts/${id}`));
    if (
      !incident.exists ||
      volunteer.data()?.verificationStatus !== 'approved' ||
      !alert.exists ||
      !(incident.data()!.invitedVolunteerIds as string[]).includes(uid)
    )
      throw new HttpsError('permission-denied', 'Không có quyền nhận ca.');
    if (
      incident.data()!.acceptedBy === uid &&
      ['accepted', 'arrived'].includes(incident.data()!.status)
    )
      return { incidentId: id, status: incident.data()!.status };
    if (
      incident.data()!.status !== 'dispatching' ||
      incident.data()!.offerExpiresAt.toMillis() <= Date.now() ||
      alert.data()!.status !== 'offered' ||
      volunteer.data()?.isAvailable !== true ||
      (volunteer.data()?.activeIncidentId && volunteer.data()!.activeIncidentId !== id)
    ) {
      throw new HttpsError('failed-precondition', 'Ca đã được nhận, hết hạn hoặc TNV đang bận.');
    }
    tx.update(ref, {
      travelProgress: null,
      volunteerLoadedRevision: 0,
      status: 'accepted',
      acceptedBy: uid,
      participantUids: FieldValue.arrayUnion(uid),
      acceptedAt: FieldValue.serverTimestamp(),
    });
    tx.create(db.collection('auditLogs').doc(), {
      actorUid: uid,
      action: 'incident-accepted',
      incidentId: id,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(volunteerRef, { activeIncidentId: id, isAvailable: false });
    tx.set(db.doc(`volunteers/${uid}/caseHistory/${id}`), {
      createdAt: incident.data()!.createdAt,
    });
    tx.update(db.doc(`reporters/${incident.data()!.reporterUid}/incidentStatuses/${id}`), {
      status: 'accepted',
      volunteerLoadedRevision: 0,
      acceptedAt: FieldValue.serverTimestamp(),
      travelProgress: null,
    });
    tx.set(
      db.doc(`patients/${incident.data()!.patientId}/incidentStatuses/${id}`),
      { status: 'accepted', travelProgress: null, acceptedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
    for (const recipient of incident.data()!.invitedVolunteerIds as string[])
      tx.update(db.doc(`volunteers/${recipient}/alerts/${id}`), {
        status: recipient === uid ? 'accepted' : 'closed',
      });
    return { incidentId: id, status: 'accepted' };
  });
});

// A reporter confirms a new patient point. Never follow the reporter automatically.
// Before assignment, cancel/recreate so selection is based on the new position.
export const updateIncidentLocation = onCall('updateIncidentLocation', async (request) => {
  const uid = requiredUid(request.auth);
  const data = validate((input) => {
    const value = objectValue(input, [
      'incidentId',
      'updateId',
      'location',
      'locationSource',
      'patientAddress',
      'destinationConfirmed',
      'locationFix',
    ]);
    const parsed = parseCreateIncident({
      cardId: 'location-only',
      requestId: 'location-only',
      location: value.location,
      ...(value.locationSource !== undefined
        ? {
            locationSource: value.locationSource,
            patientAddress: value.patientAddress,
            destinationConfirmed: value.destinationConfirmed,
          }
        : {}),
    });
    const point = parsed.location;
    let locationFix: { accuracyMeters: number; capturedAtMs: number } | undefined;
    if (value.locationFix !== undefined) {
      const fix = objectValue(value.locationFix, ['accuracyMeters', 'capturedAtMs']);
      if (
        parsed.locationSource === 'patient_pin' ||
        typeof fix.accuracyMeters !== 'number' ||
        !Number.isFinite(fix.accuracyMeters) ||
        fix.accuracyMeters < 0 ||
        fix.accuracyMeters > 30 ||
        typeof fix.capturedAtMs !== 'number' ||
        !Number.isFinite(fix.capturedAtMs) ||
        fix.capturedAtMs <= 0
      )
        throw new Error('Invalid GPS fix');
      locationFix = { accuracyMeters: fix.accuracyMeters, capturedAtMs: fix.capturedAtMs };
    }
    if (Math.abs(point.latitude) > 85) throw new Error('Location outside supported map range');
    return {
      incidentId: identifier(value.incidentId),
      updateId: identifier(value.updateId),
      location: point,
      ...(locationFix ? { locationFix } : {}),
      ...(parsed.locationSource
        ? { locationSource: parsed.locationSource, patientAddress: parsed.patientAddress ?? '' }
        : {}),
    };
  }, request.data);
  const db = getFirestore(),
    ref = db.doc(`incidents/${data.incidentId}`);
  const event = ref.collection('reportEvents').doc(makeId(`location:${uid}:${data.updateId}`)),
    fingerprint = makeId(JSON.stringify(data));
  return db.runTransaction(async (tx) => {
    const snapshot = await tx.get(ref),
      value = snapshot.data();
    if (!value || value.reporterUid !== uid)
      throw new HttpsError('permission-denied', 'Phiên này không sở hữu yêu cầu.');
    const prior = await tx.get(event);
    if (prior.exists) {
      if (prior.data()!.fingerprint !== fingerprint)
        throw new HttpsError('invalid-argument', 'Update ID already used');
      return {
        received: true,
        revision: prior.data()!.revision,
        locationRevision: prior.data()!.locationRevision,
      };
    }
    if (!value.acceptedBy || !['accepted', 'arrived'].includes(value.status))
      throw new HttpsError(
        'failed-precondition',
        'Chỉ đổi điểm sau khi TNV nhận. Trước đó hãy hủy và gửi lại để tìm TNV phù hợp.',
      );
    const now = Date.now();
    if (
      data.locationFix &&
      (now - data.locationFix.capturedAtMs > 10000 || data.locationFix.capturedAtMs > now + 5000)
    )
      throw new HttpsError(
        'failed-precondition',
        'GPS đã cũ. Lấy lại vị trí và xác nhận điểm mới.',
        { reason: 'location-stale' },
      );
    const revision = Number(value.reportRevision || 0) + 1,
      locationRevision = Number(value.locationRevision || 0) + 1,
      at = FieldValue.serverTimestamp();
    // All handover reads happen before any write. A location update must not
    // leave invitations or an arrival/ETA referring to the previous destination.
    const replacement =
      value.handover?.mode === 'automatic'
        ? await planAutomaticHandover(
            tx,
            db,
            { ...value, reportRevision: revision, locationRevision },
            data.incidentId,
            value.acceptedBy,
            makeId(`relocate-handover:${uid}:${data.updateId}`),
            now,
            { destination: data.location, renew: true, requestedBy: uid },
          )
        : null;
    const travelProgress = replacement
      ? {
          ...value.travelProgress,
          ...replacement.summary,
          etaAtMs: null,
          firstEtaAtMs: null,
          revision: Number(value.travelProgress?.revision || 0) + 1,
        }
      : null;
    replacement?.write();
    if (value.handover && !replacement) {
      tx.update(ref.collection('handoverRequests').doc(value.handover.id), {
        status: value.handover.expiresAt.toMillis() > now ? 'replaced' : 'expired',
        reasonClosed: 'destination_changed',
      });
      for (const recipient of handoverTargets(value.handover))
        tx.set(
          db.doc(`volunteers/${recipient}/alerts/${data.incidentId}`),
          { status: 'closed' },
          { merge: true },
        );
    }
    tx.set(ref.collection('private').doc('location'), data.location);
    tx.set(ref.collection('private').doc('destination'), {
      source: data.locationSource || 'reporter_gps',
      address: data.patientAddress || '',
      ...(data.locationFix ?? {}),
      confirmedAt: at,
    });
    tx.set(ref.collection('private').doc('reporter'), { revision }, { merge: true });
    tx.update(ref, {
      reportRevision: revision,
      locationRevision,
      locationUpdatedAt: at,
      status: 'accepted',
      arrivedAt: FieldValue.delete(),
      arrivedAutoCompleteAt: FieldValue.delete(),
      travelProgress,
      ...(!replacement && value.handover ? { handover: FieldValue.delete() } : {}),
    });
    tx.create(event, { revision, locationRevision, fingerprint, createdAt: at });
    tx.update(db.doc(`reporters/${uid}/incidentStatuses/${data.incidentId}`), {
      reportRevision: revision,
      locationRevision,
      status: 'accepted',
      travelProgress,
      handoverPending: !!replacement,
    });
    tx.set(
      db.doc(`patients/${value.patientId}/incidentStatuses/${data.incidentId}`),
      { status: 'accepted', travelProgress, handoverPending: !!replacement, locationRevision },
      { merge: true },
    );
    tx.set(
      db.doc(`volunteers/${value.acceptedBy}/alerts/${data.incidentId}`),
      {
        reportRevision: revision,
        locationRevision,
        reportUpdatedAt: at,
        status: 'accepted',
        travelProgress,
      },
      { merge: true },
    );
    queuePush(
      tx,
      db,
      value.acceptedBy,
      data.incidentId,
      'location',
      revision,
      Timestamp.fromMillis(Date.now() + 120000),
    );
    tx.create(db.doc(`auditLogs/${makeId(`location:${data.incidentId}:${data.updateId}`)}`), {
      action: 'incident-location-confirmed',
      actorUid: uid,
      incidentId: data.incidentId,
      createdAt: at,
    });
    return { received: true, revision, locationRevision };
  });
});

export const setVolunteerAvailability = onCall('setVolunteerAvailability', async (request) => {
  const uid = requiredUid(request.auth);
  const data = validate((input) => {
    const value = objectValue(input, ['available', 'location']);
    if (typeof value.available !== 'boolean') throw new Error('Invalid availability');
    const location = value.available
      ? parseCreateIncident({
          cardId: 'location-only',
          requestId: 'location-only',
          location: value.location,
        }).location
      : null;
    return { available: value.available, location };
  }, request.data);
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`volunteers/${uid}`);
    const volunteer = await tx.get(ref);
    if (volunteer.data()?.verificationStatus !== 'approved')
      throw new HttpsError('permission-denied', 'TNV chưa được duyệt.');
    const now = Date.now(),
      prior = volunteer.data()!;
    let autoCompleteOwn:
      | { id: string; value: FirebaseFirestore.DocumentData; cardActiveIncidentId?: string | null }
      | undefined;
    if (prior.activeIncidentId) {
      const activeSnap = await tx.get(db.doc(`incidents/${prior.activeIncidentId}`));
      if (activeSnap.exists && isArrivedAutoCompleteDue(activeSnap.data(), now)) {
        const activeCard = activeSnap.data()!.cardId
          ? await tx.get(db.doc(`cards/${activeSnap.data()!.cardId}`))
          : null;
        autoCompleteOwn = {
          id: activeSnap.id,
          value: activeSnap.data()!,
          cardActiveIncidentId: activeCard?.data()?.activeIncidentId ?? null,
        };
      } else if (data.available) {
        throw new HttpsError('failed-precondition', 'Bạn đang phụ trách một ca.');
      }
    }
    const shouldCatchUp =
      data.available &&
      data.location &&
      (!prior.isAvailable ||
        !prior.lastSeenAt?.toMillis ||
        now - prior.lastSeenAt.toMillis() > 300000 ||
        !prior.location ||
        distanceMeters(prior.location, data.location) >= 250);
    const matchedCount =
      shouldCatchUp && data.location
        ? await offerPendingIncidents(tx, db, uid, data.location, now)
        : 0;
    if (autoCompleteOwn) {
      writeAutoCompletedIncident(tx, db, autoCompleteOwn.id, autoCompleteOwn.value, now, {
        cardActiveIncidentId: autoCompleteOwn.cardActiveIncidentId,
        volunteerActiveIncidentId: prior.activeIncidentId,
        clearVolunteerAvailability: false,
      });
    }
    tx.update(ref, {
      isAvailable: data.available,
      ...(autoCompleteOwn ? { activeIncidentId: null } : {}),
      lastSeenAt: FieldValue.serverTimestamp(),
      ...(data.location ? { location: data.location } : {}),
    });
    return { available: data.available, matchedCount };
  });
});

export const finishIncident = onCall('finishIncident', async (request) => {
  const uid = requiredUid(request.auth);
  const data = validate((input) => {
    const value = objectValue(input, ['incidentId', 'outcome']);
    if (value.outcome !== 'completed' && value.outcome !== 'cancelled')
      throw new Error('Invalid outcome');
    return { incidentId: identifier(value.incidentId), outcome: value.outcome };
  }, request.data);
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`incidents/${data.incidentId}`);
    const incident = await tx.get(ref);
    if (!incident.exists) throw new HttpsError('permission-denied', 'Không có quyền với ca.');
    const value = incident.data()!;
    const volunteerRef = db.doc(`volunteers/${uid}`);
    const volunteer = await tx.get(volunteerRef);
    const permitted =
      data.outcome === 'cancelled'
        ? value.reporterUid === uid && !value.acceptedBy
        : value.acceptedBy === uid && volunteer.data()?.verificationStatus === 'approved';
    if (!permitted) throw new HttpsError('permission-denied', 'Không có quyền kết thúc ca.');
    if (value.status === data.outcome) return { status: value.status };
    if (
      data.outcome === 'cancelled'
        ? value.status !== 'dispatching'
        : !['accepted', 'arrived'].includes(value.status)
    ) {
      throw new HttpsError('failed-precondition', 'Trạng thái ca đã thay đổi.');
    }
    const cardRef = db.doc(`cards/${value.cardId}`);
    const card = await tx.get(cardRef);
    const pendingHandover = value.handover?.id
      ? await tx.get(ref.collection('handoverRequests').doc(value.handover.id))
      : null;
    if (pendingHandover?.exists && pendingHandover.data()?.status === 'pending')
      tx.update(pendingHandover.ref, {
        status: 'case-closed',
        closedAt: FieldValue.serverTimestamp(),
      });
    tx.create(db.collection('auditLogs').doc(), {
      actorUid: uid,
      action: 'incident-' + data.outcome,
      incidentId: data.incidentId,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.update(ref, {
      status: data.outcome,
      closedAt: FieldValue.serverTimestamp(),
      purgeAfter: Timestamp.fromMillis(Date.now() + 86400000),
      historyPurgeAfter: Timestamp.fromMillis(Date.now() + 30 * 86400000),
      arrivedAutoCompleteAt: FieldValue.delete(),
      closedBy: uid,
      travelProgress: null,
      handover: FieldValue.delete(),
    });
    tx.update(db.doc(`reporters/${value.reporterUid}/incidentStatuses/${data.incidentId}`), {
      status: data.outcome,
      handoverPending: false,
      travelProgress: null,
    });
    tx.set(
      db.doc(`patients/${value.patientId}/incidentStatuses/${data.incidentId}`),
      { status: data.outcome },
      { merge: true },
    );
    if (card.data()?.activeIncidentId === data.incidentId)
      tx.update(cardRef, { activeIncidentId: null });
    if (data.outcome === 'completed' && volunteer.data()?.activeIncidentId === data.incidentId)
      tx.update(volunteerRef, { activeIncidentId: null, isAvailable: false });
    for (const recipient of value.invitedVolunteerIds as string[])
      tx.update(db.doc(`volunteers/${recipient}/alerts/${data.incidentId}`), {
        status: recipient === value.acceptedBy ? data.outcome : 'closed',
      });
    return { status: data.outcome };
  });
});

export const getVolunteerIncidentDetails = onCall(
  'getVolunteerIncidentDetails',
  async (request) => {
    const uid = requiredUid(request.auth);
    const id = validate(incidentInput, request.data);
    const db = getFirestore();
    // Authorization and report are read together, so reassignment cannot race the access check.
    return db.runTransaction(async (tx) => {
      const incident = await tx.get(db.doc(`incidents/${id}`));
      const volunteer = await tx.get(db.doc(`volunteers/${uid}`));
      if (
        !incident.exists ||
        incident.data()?.acceptedBy !== uid ||
        !['accepted', 'arrived'].includes(incident.data()!.status) ||
        volunteer.data()?.verificationStatus !== 'approved'
      )
        throw new HttpsError('permission-denied', 'Chỉ TNV phụ trách ca được xem.');
      const report = await tx.get(db.doc(`incidents/${id}/private/reporter`));
      const location = await tx.get(db.doc(`incidents/${id}/private/location`));
      const patient = await tx.get(db.doc(`patients/${incident.data()!.patientId}`));
      const profile = patient?.data();
      const destination = await tx.get(db.doc(`incidents/${id}/private/destination`));
      tx.create(db.collection('auditLogs').doc(), {
        actorUid: uid,
        action: 'incident-private-read',
        incidentId: id,
        createdAt: FieldValue.serverTimestamp(),
      });
      return {
        incidentId: id,
        assignmentAtMs: incident.data()!.acceptedAt?.toMillis?.() ?? null,
        phone: report.data()?.phone ?? null,
        answers: report.data()?.answers ?? null,
        meetingNote: report.data()?.meetingNote ?? '',
        reporterPresence:
          report.data()?.reporterPresence ??
          (destination.data()?.source === 'patient_pin' ? 'left_scene' : 'with_patient'),
        revision: report.data()?.revision ?? 0,
        reportedAtMs: report.data()?.updatedAt?.toMillis?.() ?? null,
        location: location.data() ?? null,
        destination: destination.data() ?? { source: 'reporter_gps', address: '' },
        locationRevision: incident.data()!.locationRevision ?? 0,
        patientProfile: profile
          ? {
              fullName: profile.fullName,
              allergies: profile.allergies ?? [],
              medicalConditions: profile.medicalConditions ?? [],
              emergencyContactPhone: profile.emergencyContactPhone ?? null,
              emergencyContactName: profile.emergencyContactName ?? null,
              emergencyContactRelationship: profile.emergencyContactRelationship ?? null,
            }
          : null,
      };
    });
  },
);

// Re-invite additional nearby volunteers and re-ring non-declined ones while waiting.
export const escalateIncident = onCall('escalateIncident', async (request) => {
  const uid = requiredUid(request.auth);
  const id = validate(incidentInput, request.data);
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`incidents/${id}`);
    const incident = await tx.get(ref);
    const value = incident.data();
    if (!incident.exists || !value || value.reporterUid !== uid)
      throw new HttpsError('permission-denied', 'Phiên này không sở hữu yêu cầu.');
    const now = Date.now();
    const existingInvited = (value.invitedVolunteerIds || []) as string[];
    if (value.status !== 'dispatching' || value.offerExpiresAt.toMillis() <= now)
      return {
        escalated: false,
        status: value.status,
        invitedCount: existingInvited.length,
        newlyInvitedCount: 0,
        remindedCount: 0,
      };
    const lastEscalated = Number(value.lastEscalatedAtMs || value.createdAt?.toMillis?.() || 0);
    if (now - lastEscalated < 55000)
      return {
        escalated: false,
        status: 'dispatching',
        invitedCount: existingInvited.length,
        newlyInvitedCount: 0,
        remindedCount: 0,
      };
    const [locSnap, repSnap] = await Promise.all([
      tx.get(ref.collection('private').doc('location')),
      tx.get(ref.collection('private').doc('reporter')),
    ]);
    const loc = locSnap.data() as { latitude: number; longitude: number } | undefined;
    const declined = new Set((value.declinedVolunteerIds || []) as string[]);
    const alreadyInvited = new Set(existingInvited);
    let additions: { uid: string; distance: number }[] = [];
    const remainingSlots = Math.max(0, 20 - existingInvited.length);
    if (loc && remainingSlots > 0) {
      const windows = dispatchBounds(loc);
      const pages = await Promise.all(
        windows.map((window) =>
          tx.get(
            db
              .collection('volunteers')
              .where('verificationStatus', '==', 'approved')
              .where('isAvailable', '==', true)
              .where('location.latitude', '>=', window.south)
              .where('location.latitude', '<=', window.north)
              .where('location.longitude', '>=', window.west)
              .where('location.longitude', '<=', window.east)
              .where('lastSeenAt', '>=', Timestamp.fromMillis(now - 300000))
              .where('lastSeenAt', '<=', Timestamp.fromMillis(now + 60000))
              .orderBy('location.latitude')
              .orderBy('location.longitude')
              .orderBy('lastSeenAt')
              .limit(1001),
          ),
        ),
      );
      const candidates = [
        ...new Map(pages.flatMap((page) => page.docs).map((item) => [item.id, item])).values(),
      ];
      additions = candidates
        .flatMap((doc) => {
          const volunteer = doc.data();
          const vLoc = volunteer.location;
          if (
            doc.id === value.patientId ||
            alreadyInvited.has(doc.id) ||
            declined.has(doc.id) ||
            volunteer.activeIncidentId ||
            !vLoc ||
            typeof vLoc.latitude !== 'number' ||
            typeof vLoc.longitude !== 'number' ||
            !Number.isFinite(vLoc.latitude) ||
            !Number.isFinite(vLoc.longitude) ||
            typeof volunteer.lastSeenAt?.toMillis !== 'function' ||
            now - volunteer.lastSeenAt.toMillis() > 300000 ||
            volunteer.lastSeenAt.toMillis() > now + 60000
          )
            return [];
          const distance = distanceMeters(loc, vLoc);
          return distance <= 5000 ? [{ uid: doc.id, distance }] : [];
        })
        .sort((a, b) => a.distance - b.distance)
        .slice(0, Math.min(5, remainingSlots));
    }
    const wave = Number(value.escalationWave || 0) + 1;
    const mergedInvited = [...existingInvited, ...additions.map((p) => p.uid)];
    const pushRevision = 1000 + wave;
    tx.update(ref, {
      escalationWave: wave,
      lastEscalatedAtMs: now,
      invitedVolunteerIds: mergedInvited,
    });
    for (const person of additions) {
      tx.create(db.doc(`volunteers/${person.uid}/alerts/${id}`), {
        incidentId: id,
        status: 'offered',
        createdAt: value.createdAt,
        offerExpiresAt: value.offerExpiresAt,
        distanceMeters: Math.round(person.distance),
        reportRevision: Number(value.reportRevision || 0),
        answers: repSnap.data()?.answers ?? null,
        patientClinical: value.patientClinical ?? null,
      });
      queuePush(tx, db, person.uid, id, 'request', pushRevision, value.offerExpiresAt);
    }
    const toRemind = existingInvited.filter((vUid) => !declined.has(vUid));
    for (const vUid of toRemind) {
      queuePush(tx, db, vUid, id, 'request', pushRevision, value.offerExpiresAt);
    }
    if (additions.length) {
      tx.set(
        db.doc(`patients/${value.patientId}/incidentStatuses/${id}`),
        { invitedCount: mergedInvited.length },
        { merge: true },
      );
      tx.update(db.doc(`reporters/${uid}/incidentStatuses/${id}`), {
        invitedCount: mergedInvited.length,
      });
    }
    return {
      escalated: true,
      wave,
      invitedCount: mergedInvited.length,
      newlyInvitedCount: additions.length,
      remindedCount: toRemind.length,
    };
  });
});

// Only the session which created the incident may restore its own report draft.
export const getBystanderReport = onCall('getBystanderReport', async (request) => {
  const uid = requiredUid(request.auth),
    id = validate(incidentInput, request.data),
    db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`incidents/${id}`),
      incident = await tx.get(ref),
      value = incident.data();
    if (!value || value.reporterUid !== uid)
      throw new HttpsError('permission-denied', 'Phiên này không sở hữu yêu cầu.');
    if (
      !['dispatching', 'accepted', 'arrived'].includes(value.status) ||
      (value.status === 'dispatching' && value.offerExpiresAt.toMillis() <= Date.now())
    )
      throw new HttpsError('failed-precondition', 'Ca đã đóng hoặc hết hạn.');
    const report = (await tx.get(ref.collection('private').doc('reporter'))).data();
    const destination = (await tx.get(ref.collection('private').doc('destination'))).data();
    return {
      phone: report?.phone ?? '',
      answers: report?.answers ?? null,
      meetingNote: report?.meetingNote ?? '',
      reporterPresence:
        report?.reporterPresence ??
        (destination?.source === 'patient_pin' ? 'left_scene' : 'with_patient'),
      revision: Number(value.reportRevision || 0),
      reportedAtMs: report?.updatedAt?.toMillis?.() ?? null,
    };
  });
});
