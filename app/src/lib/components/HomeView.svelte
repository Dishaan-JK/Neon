<script>
  import { createEventDispatcher } from 'svelte';
  const dispatch = createEventDispatcher();
  export let displayName = '';
  export let exercises = [];
  export let selectedExercise = '';
  export let recentWorkouts = [];
  export let model = { installed: false, loaded: false };
  export let theme = 'dark';
  export let notice = '';
  export let plannedSets = 3;
  export let repsPerSet = 10;
  let profileOpen = false;
  let profileButton;

  function choose(id) { dispatch('choose', { id }); }
  function chooseTheme(value) { dispatch('themechange', { theme: value }); }
  function closeProfile() { profileOpen = false; }
  function closeProfileWhenOutside(event) {
    if (!event.target?.closest?.('.profile-menu')) closeProfile();
  }
  function handleWindowKeydown(event) {
    if (event.key === 'Escape' && profileOpen) {
      closeProfile();
      profileButton?.focus();
    }
  }
  function shortDate(timestamp) {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(timestamp));
  }
  function shortDuration(seconds) {
    const minutes = Math.floor((seconds || 0) / 60);
    return `${minutes} min`;
  }
</script>

<svelte:window on:pointerdown={closeProfileWhenOutside} on:focusin={closeProfileWhenOutside} on:keydown={handleWindowKeydown} />

<main class="app-screen home-screen">
  <header class="topbar">
    <div class="brand-lockup compact"><span class="brand-mark">N</span><span>NEON <i>FORM COACH</i></span></div>
    <div class="header-actions">
      {#if model.loaded}<span class="model-loaded-indicator" role="status"><span class="status-dot"></span>MODEL LOADED</span>{/if}
      <div class="profile-menu">
        <button bind:this={profileButton} class="avatar-button" aria-label="Open profile settings" aria-expanded={profileOpen} aria-controls="profile-card" title="Profile settings" on:click={() => profileOpen = !profileOpen}>{displayName.slice(0, 1).toUpperCase() || 'N'}</button>
        {#if profileOpen}
          <section class="profile-card" id="profile-card" aria-label="Profile settings">
            <div class="profile-card-heading">
              <span class="profile-card-avatar" aria-hidden="true">{displayName.slice(0, 1).toUpperCase() || 'N'}</span>
              <span><strong>{displayName || 'Your profile'}</strong><small>Local profile</small></span>
            </div>
            <div class="appearance-setting">
              <span class="appearance-label">Appearance</span>
              <div class="theme-switch" role="group" aria-label="Color theme">
                <button class:active={theme === 'light'} aria-pressed={theme === 'light'} on:click={() => chooseTheme('light')}><span aria-hidden="true">☼</span> Light</button>
                <button class:active={theme === 'dark'} aria-pressed={theme === 'dark'} on:click={() => chooseTheme('dark')}><span aria-hidden="true">◐</span> Dark</button>
              </div>
            </div>
            <button class="profile-logout" on:click={() => { closeProfile(); dispatch('signout'); }}><span>Log out</span><span aria-hidden="true">↗</span></button>
          </section>
        {/if}
      </div>
    </div>
  </header>
  {#if notice}<p class="home-notice" role="status">{notice}</p>{/if}
  <div class="home-layout">
    <div class="home-main">
      <section class="home-heading">
        <p class="eyebrow">GOOD TO SEE YOU{displayName ? `, ${displayName.toUpperCase()}` : ''}</p>
        <h1>What are we<br />working on?</h1>
        <p class="subtle">Choose a movement to begin your session.</p>
      </section>

      <section class="exercise-list" aria-label="Choose an exercise">
        {#each exercises as exercise}
          <button class:chosen={selectedExercise === exercise.id} class="exercise-option" on:click={() => choose(exercise.id)} aria-pressed={selectedExercise === exercise.id}>
            <span class="exercise-symbol" aria-hidden="true">
              {#if exercise.icon === 'curl'}<svg viewBox="0 0 32 32"><path d="M8 8c2-2 5-1 6 1l3 5 3-2 4 5-6 4c-3 2-7 1-9-2l-4-6 3-5Z"/><path d="m17 14 4-4 4 4"/></svg>
              {:else if exercise.icon === 'squat'}<svg viewBox="0 0 32 32"><circle cx="16" cy="6" r="3"/><path d="m14 11 4 6-3 5-7 2m10-7 5 4 2 7m-11-11-5 3-4-2"/></svg>
              {:else}<svg viewBox="0 0 32 32"><circle cx="16" cy="6" r="3"/><path d="M16 10v10m0-7 7-7m-7 7-6-5m6 12-5 7m5-7 5 7"/><path d="M22 4h5"/></svg>{/if}
            </span>
            <span class="exercise-copy"><span class="exercise-tag">{exercise.tag}</span><strong>{exercise.name}</strong><small>{exercise.detail}</small></span>
            <span class="radio-indicator" aria-hidden="true"><span></span></span>
          </button>
        {/each}
      </section>

      <section class="prescription-panel" aria-labelledby="prescription-heading">
        <div><p class="eyebrow">WORKOUT PLAN</p><h2 id="prescription-heading">Set your targets</h2></div>
        <div class="prescription-fields">
          <label>Sets<input type="number" min="1" max="20" step="1" bind:value={plannedSets} /></label>
          <label>Reps per set<input type="number" min="1" max="100" step="1" bind:value={repsPerSet} /></label>
        </div>
        <p class="prescription-note">Rep counts and set prompts use compact local voice clips generated with Kokoro q8 and the af_heart voice. Speech plays immediately without loading a large model on your device.</p>
      </section>
    </div>

    <aside class="home-sidebar" aria-label="Coach and recent workout">
      <p class="eyebrow">YOUR SESSION TOOLS</p>
      <button class="model-summary" on:click={() => dispatch('openmodel')}>
        <span class="model-icon">✳</span>
        <span><strong>On-device coach</strong><small>{model.loaded ? 'Local model ready' : model.installed ? 'Model imported · tap to load' : 'Optional GGUF model for AI tips'}</small></span>
        <span class="summary-action">{model.loaded ? 'READY' : 'SET UP'}</span>
      </button>

      <section class="recent-workouts" aria-label="Recent workout history">
        <header class="recent-workouts-heading">
          <p class="eyebrow">RECENT SESSIONS</p>
          {#if recentWorkouts.length > 3}<button class="view-more-button" on:click={() => dispatch('openhistory')}>View more <span>→</span></button>{/if}
        </header>
        {#if recentWorkouts.length}
          <div class="recent-workout-list">
            {#each recentWorkouts.slice(0, 3) as workout (workout.id)}
              <article class="recent-workout-item">
                <div class="recent-workout-heading"><strong>{workout.exerciseName}</strong><small>{shortDate(workout.endedAt)}</small></div>
                <div class="recent-workout-stats">
                  {#if workout.plannedSets == null}
                    <span>{workout.sets == null ? '—' : workout.sets} {workout.sets === 1 ? 'set' : 'sets'}</span>
                  {:else}
                    <span>{workout.sets}/{workout.plannedSets} sets</span>
                  {/if}
                  <span>{workout.reps} reps</span>
                  {#if workout.targetRepsPerSet != null}<span>{workout.targetRepsPerSet} per set</span>{/if}
                  {#if workout.completed === false}<span>Incomplete</span>{/if}
                  <span>{shortDuration(workout.durationSeconds)}</span>
                </div>
              </article>
            {/each}
          </div>
        {:else}
          <div class="recent-empty"><span class="recent-empty-mark">↗</span><div><strong>Start your first set</strong><small>Your latest workout will show here.</small></div></div>
        {/if}
      </section>

      <div class="home-action"><button class="button primary wide start-button" on:click={() => dispatch('start')}>Start session <span>→</span></button><p class="camera-hint">Camera runs only while you monitor a set.</p></div>
    </aside>
  </div>
</main>
