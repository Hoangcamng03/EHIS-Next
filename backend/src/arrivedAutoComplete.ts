import {
  FieldValue,
  Timestamp,
  type DocumentData,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';

export const ARRIVED_AUTO_COMPLETE_MS = 30 * 60 * 1000;

export function isArrivedAutoCompleteDue(
  incident: { status?: string; arrivedAt?: { toMillis?: () => number } } | undefined | null,
  now: number,
): boolean {
  if (!incident || incident.status !== 'arrived') return false;
  const arrivedMs = incident.arrivedAt?.toMillis?.();
  return typeof arrivedMs === 'number' && Number.isFinite(arrivedMs) && now - arrivedMs >= ARRIVED_AUTO_COMPLETE_MS;
}

export function writeAutoCompletedIncident(
  tx: Transaction,
  db: Firestore,
  incidentId: string,
  value: DocumentData,
  now: number,
  options: {
    cardActiveIncidentId?: string | null;
    volunteerActiveIncidentId?: string | null;
    clearVolunteerAvailability?: boolean;
  } = {},
) {
  const closedAt = Timestamp.fromMillis(now);
  tx.update(db.doc(`incidents/${incidentId}`), {
    status: 'completed',
    closedAt,
    autoCompleted: true,
    closedBy: 'system:arrived-timeout',
    purgeAfter: Timestamp.fromMillis(now + 86400000),
    historyPurgeAfter: Timestamp.fromMillis(now + 30 * 86400000),
    arrivedAutoCompleteAt: FieldValue.delete(),
    travelProgress: null,
    handover: FieldValue.delete(),
  });
  tx.update(db.doc(`reporters/${value.reporterUid}/incidentStatuses/${incidentId}`), {
    status: 'completed',
    handoverPending: false,
    travelProgress: null,
  });
  tx.set(
    db.doc(`patients/${value.patientId}/incidentStatuses/${incidentId}`),
    { status: 'completed' },
    { merge: true },
  );
  if (options.cardActiveIncidentId === incidentId && value.cardId) {
    tx.update(db.doc(`cards/${value.cardId}`), { activeIncidentId: null });
  }
  if (value.acceptedBy && options.volunteerActiveIncidentId === incidentId) {
    tx.update(db.doc(`volunteers/${value.acceptedBy}`), {
      activeIncidentId: null,
      ...(options.clearVolunteerAvailability !== false ? { isAvailable: false } : {}),
    });
  }
  for (const recipient of (value.invitedVolunteerIds || []) as string[]) {
    tx.set(
      db.doc(`volunteers/${recipient}/alerts/${incidentId}`),
      { status: recipient === value.acceptedBy ? 'completed' : 'closed' },
      { merge: true },
    );
  }
  tx.create(db.collection('auditLogs').doc(), {
    actorUid: value.acceptedBy || 'system',
    action: 'incident-auto-completed',
    incidentId,
    createdAt: closedAt,
  });
}
