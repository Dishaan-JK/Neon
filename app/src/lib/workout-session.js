/**
 * Pure workout prescription state machine. LiveSession.svelte feeds cumulative
 * pose reps and timer ticks into this module; it emits events that the UI and
 * voice-client.js can announce. workout-store.js persists the resulting record.
 */
const COUNT_IN_MS = 3_000;
const REST_MS = 30_000;

export function validatePrescription(sets, repsPerSet) {
  /** Bound user-entered plans before timers or rep counters are initialized. */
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
  /** Keep set timing/counting deterministic and independent from Svelte state. */
  const { plannedSets, targetRepsPerSet } = validatePrescription(sets, repsPerSet);
  let phase = 'waiting';
  let currentSet = 1;
  let repsThisSet = 0;
  let totalReps = 0;
  let lastObservedReps = 0;
  let deadline = 0;
  const completedSetReps = [];

  function begin(now, cumulativeReps) {
    /** Start only once and baseline the tracker to avoid counting old reps. */
    if (phase !== 'waiting') return [];
    lastObservedReps = safeCount(cumulativeReps);
    phase = 'countdown';
    deadline = now + COUNT_IN_MS;
    return [{ type: 'countdown-start', set: currentSet }];
  }

  function observeReps(cumulativeReps, now) {
    /** Convert tracker counter increases into per-rep and set-complete events. */
    const nextTotal = safeCount(cumulativeReps);
    const increase = nextTotal - lastObservedReps;
    lastObservedReps = nextTotal;
    if (phase !== 'active' || increase <= 0) return [];

    const events = [];
    // Process each newly observed rep so callers hear every count, even if a
    // worker reports multiple completed reps between UI updates.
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
    /** Begin the next set after the user acknowledges the completed rest. */
    if (phase !== 'ready' || currentSet >= plannedSets) return [];
    currentSet += 1;
    repsThisSet = 0;
    lastObservedReps = safeCount(cumulativeReps);
    phase = 'countdown';
    deadline = now + COUNT_IN_MS;
    return [{ type: 'countdown-start', set: currentSet }];
  }

  function tick(now) {
    /** Advance countdown/rest deadlines; callers schedule this with a timer. */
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
    /** Return a copy for rendering, including remaining countdown/rest seconds. */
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
    /** Capture completed sets and any partial active set for history storage. */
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
  /** Ignore invalid/decreasing tracker values instead of corrupting totals. */
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
