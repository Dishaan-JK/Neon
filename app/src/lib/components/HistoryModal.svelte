<script>
  import { createEventDispatcher } from 'svelte';
  const dispatch = createEventDispatcher();
  export let workouts = [];

  function dateTime(timestamp) {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp));
  }

  function duration(seconds) {
    const minutes = Math.floor((seconds || 0) / 60);
    const remainder = (seconds || 0) % 60;
    return remainder ? `${minutes}m ${String(remainder).padStart(2, '0')}s` : `${minutes} min`;
  }
</script>

<div class="modal-backdrop history-backdrop" role="presentation" on:click={(event) => { if (event.target === event.currentTarget) dispatch('close'); }}>
  <dialog open class="history-modal" aria-modal="true" aria-labelledby="history-title">
    <header class="history-modal-header">
      <div><p class="eyebrow">YOUR TRAINING LOG</p><h2 id="history-title">Workout history</h2></div>
      <button class="modal-close" aria-label="Close workout history" on:click={() => dispatch('close')}>×</button>
    </header>
    <div class="history-list" aria-label={`${workouts.length} saved workout sessions`}>
      {#each workouts as workout (workout.id)}
        <article class="history-item">
          <div class="history-item-heading"><div><strong>{workout.exerciseName}</strong><small>{dateTime(workout.endedAt)}</small></div></div>
          <div class="history-metrics">
            <div class="history-metric"><span>{workout.plannedSets == null ? 'SETS' : 'SETS DONE / PLAN'}</span><strong>{workout.plannedSets == null ? (workout.sets == null ? '—' : workout.sets) : `${workout.sets}/${workout.plannedSets}`}</strong></div>
            <div class="history-metric"><span>TOTAL REPS</span><strong>{workout.reps ?? 0}</strong></div>
            {#if workout.targetRepsPerSet != null}<div class="history-metric"><span>REPS TARGET / SET</span><strong>{workout.targetRepsPerSet}</strong></div>{/if}
            {#if Array.isArray(workout.setReps)}<div class="history-metric"><span>REPS BY SET</span><strong>{workout.setReps.join(' · ') || '—'}</strong></div>{/if}
            {#if workout.completed != null}<div class="history-metric"><span>STATUS</span><strong>{workout.completed ? 'Complete' : 'Incomplete'}</strong></div>{/if}
            {#if workout.exerciseId === 'curl'}
              <div class="history-metric"><span>LEFT ARM</span><strong>{workout.leftReps == null ? '—' : workout.leftReps}</strong></div>
              <div class="history-metric"><span>RIGHT ARM</span><strong>{workout.rightReps == null ? '—' : workout.rightReps}</strong></div>
            {/if}
            <div class="history-metric"><span>DURATION</span><strong>{duration(workout.durationSeconds)}</strong></div>
          </div>
        </article>
      {/each}
    </div>
    <p class="privacy-note centered"><span class="status-dot"></span> Sessions are stored in this browser.</p>
  </dialog>
</div>
