import { openLocalDatabase, requestResult, storageMessage, transactionDone } from './local-db.js';

/**
 * Workout-history repository used by HomeView/HistoryModal through the app UI.
 * It stores normalized records in local-db.js's workouts object store and keeps
 * all browser persistence concerns out of the camera and session state machines.
 */
export async function listWorkouts() {
  /** Read all workout rows and place the newest completed session first. */
  const database = await openLocalDatabase();
  const workouts = await requestResult(database.transaction('workouts', 'readonly').objectStore('workouts').getAll());
  return workouts.sort((left, right) => right.endedAt - left.endedAt);
}

export async function saveWorkout({ exerciseId, exerciseName, reps, sets, plannedSets, targetRepsPerSet, setReps, completed, leftReps, rightReps, durationSeconds }) {
  /** Validate record shape, commit atomically, and return the generated row id. */
  const database = await openLocalDatabase();
  const transaction = database.transaction('workouts', 'readwrite');
  const store = transaction.objectStore('workouts');
  const record = {
    exerciseId,
    exerciseName,
    reps: Math.max(0, Number(reps) || 0),
    sets: Math.max(0, Number(sets) || 0),
    ...(plannedSets == null ? {} : { plannedSets: Math.max(0, Number(plannedSets) || 0) }),
    ...(targetRepsPerSet == null ? {} : { targetRepsPerSet: Math.max(0, Number(targetRepsPerSet) || 0) }),
    ...(Array.isArray(setReps) ? { setReps: setReps.map((count) => Math.max(0, Number(count) || 0)) } : {}),
    ...(completed == null ? {} : { completed: Boolean(completed) }),
    ...(leftReps == null ? {} : { leftReps: Math.max(0, Number(leftReps) || 0) }),
    ...(rightReps == null ? {} : { rightReps: Math.max(0, Number(rightReps) || 0) }),
    durationSeconds: Math.max(1, Number(durationSeconds) || 1),
    endedAt: Date.now(),
  };
  // Observe transaction completion alongside the add request: the request may
  // succeed before IndexedDB later aborts the enclosing transaction.
  const done = transactionDone(transaction);
  try {
    const id = await requestResult(store.add(record));
    await done;
    return { ...record, id };
  } catch (error) {
    try { transaction.abort(); } catch { /* already closed */ }
    throw new Error(storageMessage(error, 'This workout could not be saved locally.'));
  }
}
