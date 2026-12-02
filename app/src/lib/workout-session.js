const COUNT_IN_MS = 3_000;
const REST_MS = 30_000;

export function validatePrescription(sets, repsPerSet) {
  const parsedSets = Number(sets);
  const parsedReps = Number(repsPerSet);
  if (!Number.isInteger(parsedSets) || parsedSets < 1 || parsedSets > 20) {
    throw new Error('Enter a whole number from 1 to 20 sets.');
  }
  if (!Number.isInteger(parsedReps) || parsedReps < 1 || parsedReps > 100) {
    throw new Error('Enter a whole number from 1 to 100 reps per set.');
  }
  return { plannedSets: parsedSets, targetRepsPerSet: parsedReps };
}

export function createWorkoutSession(sets, repsPerSet) {
  const { plannedSets, targetRepsPerSet } = validatePrescription(sets, repsPerSet);
  let phase = 'waiting';
  let currentSet = 1;
  let repsThisSet = 0;
  let totalReps = 0;
  let lastObservedReps = 0;
  let deadline = 0;
  const completedSetReps = [];

  function begin(now, cumulativeReps) {
    if (phase !== 'waiting') return [];
    lastObservedReps = safeCount(cumulativeReps);
    phase = 'countdown';
    deadline = now + COUNT_IN_MS;
    return [{ type: 'countdown-start', set: currentSet }];
  }

  function observeReps(cumulativeReps, now) {
    const nextTotal = safeCount(cumulativeReps);
    const increase = nextTotal - lastObservedReps;
    lastObservedReps = nextTotal;
    if (phase !== 'active' || increase <= 0) return [];

    const events = [];
    for (let i = 0; i < increase && repsThisSet < targetRepsPerSet; i += 1) {
      repsThisSet += 1;
      totalReps += 1;
      events.push({ type: 'rep', count: repsThisSet, set: currentSet });
      if (repsThisSet === targetRepsPerSet) {
        completedSetReps.push(repsThisSet);
        const finalSet = currentSet === plannedSets;
        phase = finalSet ? 'complete' : 'rest';
        deadline = finalSet ? 0 : now + REST_MS;
        events.push({ type: 'set-complete', set: currentSet, finalSet });
        if (finalSet) events.push({ type: 'workout-complete' });
        break;
      }
    }
    return events;
  }

  function readyForNextSet(now, cumulativeReps) {
    if (phase !== 'ready' || currentSet >= plannedSets) return [];
    currentSet += 1;
    repsThisSet = 0;
    lastObservedReps = safeCount(cumulativeReps);
    phase = 'countdown';
    deadline = now + COUNT_IN_MS;
    return [{ type: 'countdown-start', set: currentSet }];
  }

  function tick(now) {
    if (now < deadline) return [];
    if (phase === 'countdown') {
      phase = 'active';
      deadline = 0;
      return [{ type: 'set-started', set: currentSet }];
    }
    if (phase === 'rest') {
      phase = 'ready';
      deadline = 0;
      return [{ type: 'rest-complete', set: currentSet }];
    }
    return [];
  }

  function snapshot(now = Date.now()) {
    return {
      phase,
      currentSet,
      plannedSets,
      targetRepsPerSet,
      repsThisSet,
      totalReps,
      completedSets: completedSetReps.length,
      completedSetReps: [...completedSetReps],
      countdownValue: phase === 'countdown' ? Math.max(1, Math.ceil((deadline - now) / 1_000)) : 0,
      restSeconds: phase === 'rest' ? Math.max(0, Math.ceil((deadline - now) / 1_000)) : 0,
    };
  }

  function result() {
    const setReps = [...completedSetReps];
    if (phase === 'active' && repsThisSet > 0) setReps.push(repsThisSet);
    return {
      plannedSets,
      targetRepsPerSet,
      completedSets: completedSetReps.length,
      totalReps,
      setReps,
      completed: phase === 'complete',
      phase,
    };
  }

  return { begin, observeReps, readyForNextSet, tick, snapshot, result };
}

function safeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
