<script>
  import { createEventDispatcher } from 'svelte';
  const dispatch = createEventDispatcher();
  export let exercises = [];
  export let selectedExercise = 'curl';
  export let recentWorkouts = [];
  export let notice = '';
  export let theme = 'dark';
  export let plannedSets = 3;
  export let repsPerSet = 10;
  const date = (time) => new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(time));
</script>
<main class="app-screen home-screen">
  <header class="topbar"><div class="brand-lockup compact"><span class="brand-mark">N</span><span>NEON <i>FORM COACH</i></span></div><button class="avatar-button" aria-label="Switch color theme" on:click={() => dispatch('themechange')}>{theme === 'dark' ? '☼' : '◐'}</button></header>
  {#if notice}<p class="home-notice" role="status">{notice}</p>{/if}
  <div class="home-layout"><div class="home-main"><section class="home-heading"><p class="eyebrow">READY WHEN YOU ARE</p><h1>Choose your<br />movement.</h1><p class="subtle">Camera monitoring starts only when you begin.</p></section>
    <section class="exercise-list" aria-label="Choose an exercise">{#each exercises as exercise}<button class:chosen={selectedExercise===exercise.id} class="exercise-option" on:click={() => selectedExercise=exercise.id} aria-pressed={selectedExercise===exercise.id}><span class="exercise-symbol" aria-hidden="true">{exercise.icon==='curl'?'↗':'◉'}</span><span class="exercise-copy"><span class="exercise-tag">{exercise.tag}</span><strong>{exercise.name}</strong><small>{exercise.detail}</small></span><span class="radio-indicator"></span></button>{/each}</section>
    <section class="prescription-panel"><div><p class="eyebrow">WORKOUT PLAN</p><h2>Set your targets</h2></div><div class="prescription-fields"><label>Sets<input type="number" min="1" max="20" bind:value={plannedSets}/></label><label>Reps per set<input type="number" min="1" max="100" bind:value={repsPerSet}/></label></div><p class="prescription-note">Short workout prompts play from the bundled local voice clips.</p></section>
  </div><aside class="home-sidebar" aria-label="Recent workouts"><section class="recent-workouts"><header class="recent-workouts-heading"><p class="eyebrow">RECENT SESSIONS</p>{#if recentWorkouts.length>3}<button class="view-more-button" on:click={() => dispatch('openhistory')}>View more →</button>{/if}</header>{#if recentWorkouts.length}<div class="recent-workout-list">{#each recentWorkouts.slice(0,3) as workout (workout.id)}<article class="recent-workout-item"><div class="recent-workout-heading"><strong>{workout.exerciseName}</strong><small>{date(workout.endedAt)}</small></div><div class="recent-workout-stats"><span>{workout.sets}/{workout.plannedSets} sets</span><span>{workout.reps} reps</span><span>{Math.floor(workout.durationSeconds/60)} min</span></div></article>{/each}</div>{:else}<div class="recent-empty"><span class="recent-empty-mark">↗</span><div><strong>No sessions yet</strong><small>Your workouts will appear here.</small></div></div>{/if}</section><div class="home-action"><button class="button primary wide start-button" on:click={() => dispatch('start')}>Start session <span>→</span></button><p class="camera-hint">Your camera stays in this browser.</p></div></aside></div>
</main>
