<script>
  import { onDestroy, onMount, tick } from 'svelte';
  import { nativeCall } from './lib/native.js';
  import { startPoseMonitor } from './lib/monitor.js';

  const exercises = [
    { id: 'curl', name: 'Bicep curls', detail: 'Keep your body still', tag: 'ARMS', icon: 'curl' },
    { id: 'squat', name: 'Squats', detail: 'Turn side-on to the camera', tag: 'LEGS', icon: 'squat' },
    { id: 'tricep', name: 'Seated overhead tricep extension', detail: 'Keep one arm above your head', tag: 'ARMS', icon: 'tricep' },
  ];

  let screen = 'auth';
  let authMode = 'login';
  let hasAccount = false;
  let displayName = '';
  let inputName = '';
  let pin = '';
  let authError = '';
  let selectedExercise = 'curl';
  let cameraError = '';
  let monitorStatus = 'Starting camera';
  let monitorState = { reps: 0, phase: 'Get ready', cue: 'Stand where your full movement is visible', degrees: null };
  let videoElement;
  let canvasElement;
  let monitorController;
  let sessionStartedAt = 0;
  let sessionGeneration = 0;
  let elapsedSeconds = 0;
  let timer;
  let localModel = { installed: false, loaded: false, fileName: '', sizeBytes: 0 };
  let modelModal = false;
  let modelBusy = false;
  let modelProgress = null;
  let modelError = '';
  let coachNote = '';
  let coachBusy = false;
  let recentWorkouts = [];

  $: selected = exercises.find((exercise) => exercise.id === selectedExercise) ?? exercises[0];
  $: elapsedLabel = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`;

  onMount(() => {
    window.__neonHandleBack = () => {
      if (modelModal) {
        modelModal = false;
        return true;
      }
      if (screen === 'monitor') {
        void stopSession(true);
        return true;
      }
      return false;
    };
    void initialize();
    return () => { delete window.__neonHandleBack; };
  });

  async function initialize() {
    try {
      const session = await nativeCall('getSession');
      hasAccount = session.hasAccount;
      displayName = session.displayName ?? '';
      if (session.authenticated) screen = 'home';
      else if (!hasAccount) authMode = 'register';
      recentWorkouts = (await nativeCall('getWorkouts')).items;
      await refreshModelStatus();
    } catch (error) {
      authError = error.message;
    }
  }

  onDestroy(() => {
    monitorController?.stop();
    clearInterval(timer);
  });

  async function refreshModelStatus() {
    try { localModel = await nativeCall('getModelStatus'); }
    catch { localModel = { installed: false, loaded: false, fileName: '', sizeBytes: 0 }; }
  }

  async function submitAuth(event) {
    event.preventDefault();
    authError = '';
    try {
      const session = authMode === 'register'
        ? await nativeCall('register', { name: inputName.trim(), pin })
        : await nativeCall('login', { pin });
      displayName = session.displayName;
      hasAccount = true;
      pin = '';
      screen = 'home';
      recentWorkouts = (await nativeCall('getWorkouts')).items;
      await refreshModelStatus();
    } catch (error) {
      authError = error.message;
    }
  }

  async function signOut() {
    await stopSession(false);
    await nativeCall('logout');
    displayName = '';
    inputName = '';
    authMode = 'login';
    screen = 'auth';
  }

  async function startSession() {
    const generation = ++sessionGeneration;
    cameraError = '';
    coachNote = '';
    monitorState = { reps: 0, phase: 'Get ready', cue: 'Stand where your full movement is visible', degrees: null };
    screen = 'monitor';
    await tick();
    try {
      const controller = await startPoseMonitor(
        videoElement,
        canvasElement,
        selectedExercise,
        (state) => { monitorState = state; },
        (status) => { monitorStatus = status; },
      );
      if (generation !== sessionGeneration) {
        controller.stop();
        return;
      }
      monitorController = controller;
      sessionStartedAt = Date.now();
      elapsedSeconds = 0;
      clearInterval(timer);
      timer = setInterval(() => { elapsedSeconds = Math.floor((Date.now() - sessionStartedAt) / 1000); }, 1000);
    } catch (error) {
      if (generation !== sessionGeneration) return;
      cameraError = error.message || 'Camera could not start. Check the camera permission and try again.';
      monitorStatus = 'Camera unavailable';
    }
  }

  async function stopSession(save = true) {
    sessionGeneration += 1;
    monitorController?.stop();
    monitorController = null;
    clearInterval(timer);
    if (save && sessionStartedAt) {
      const duration = Math.max(1, Math.floor((Date.now() - sessionStartedAt) / 1000));
      try {
        await nativeCall('saveWorkout', {
          exerciseId: selectedExercise,
          exerciseName: selected.name,
          reps: monitorState.reps,
          durationSeconds: duration,
        });
        recentWorkouts = (await nativeCall('getWorkouts')).items;
      } catch (error) {
        cameraError = `Session ended, but it could not be saved: ${error.message}`;
      }
    }
    sessionStartedAt = 0;
    if (screen === 'monitor') screen = 'home';
  }

  async function askLocalCoach() {
    if (!localModel.loaded) {
      modelModal = true;
      return;
    }
    modelError = '';
    coachNote = '';
    coachBusy = true;
    try {
      const result = await nativeCall('coach', {
        exercise: selected.name,
        reps: monitorState.reps,
        cue: monitorState.cue,
      });
      coachNote = result.text;
    } catch (error) {
      modelError = error.message;
    } finally {
      coachBusy = false;
    }
  }

  async function chooseModel() {
    modelError = '';
    modelBusy = true;
    modelProgress = { percent: 0, label: 'Opening files' };
    try {
      await nativeCall('selectModel', {}, (progress) => { modelProgress = progress; });
      await refreshModelStatus();
      modelProgress = null;
    } catch (error) {
      modelError = error.message;
      modelProgress = null;
    } finally {
      modelBusy = false;
    }
  }

  async function loadModel() {
    modelError = '';
    modelBusy = true;
    try {
      await nativeCall('loadModel');
      await refreshModelStatus();
    } catch (error) {
      modelError = error.message;
    } finally {
      modelBusy = false;
    }
  }

  async function unloadModel() {
    modelError = '';
    modelBusy = true;
    try {
      await nativeCall('unloadModel');
      await refreshModelStatus();
    } catch (error) {
      modelError = error.message;
    } finally {
      modelBusy = false;
    }
  }
</script>

<svelte:head>
  <meta name="color-scheme" content="dark" />
</svelte:head>

{#if screen === 'auth'}
  <main class="auth-screen">
    <div class="brand-lockup"><span class="brand-mark">N</span><span>NEON <i>FORM COACH</i></span></div>
    <section class="auth-content">
      <p class="eyebrow">YOUR TRAINING, ON YOUR DEVICE</p>
      <h1>{authMode === 'register' ? 'Create your profile' : 'Welcome back'}</h1>
      <p class="subtle auth-copy">A simple workout coach that keeps your camera and sessions on this phone.</p>
      <form on:submit={submitAuth} class="auth-form">
        {#if authMode === 'register'}
          <label for="name">Name</label>
          <input id="name" bind:value={inputName} maxlength="32" autocomplete="name" placeholder="What should we call you?" required />
        {/if}
        <label for="pin">{authMode === 'register' ? 'Create a 4 to 12 digit PIN' : 'Your PIN'}</label>
        <input id="pin" bind:value={pin} type="password" inputmode="numeric" pattern="[0-9]{4,12}" minlength="4" maxlength="12" autocomplete="current-password" placeholder="••••" required />
        {#if authError}<p class="inline-error" role="alert">{authError}</p>{/if}
        <button class="button primary wide" type="submit">{authMode === 'register' ? 'Create profile' : 'Sign in'} <span>→</span></button>
      </form>
      {#if !hasAccount || authMode === 'register'}
        <button class="text-button auth-switch" on:click={() => { authMode = authMode === 'register' ? 'login' : 'register'; authError = ''; }}>
          {authMode === 'register' ? 'I already have a profile' : 'Set up a local profile'}
        </button>
      {/if}
      <p class="privacy-note"><span class="status-dot"></span> No account or workout data leaves this device.</p>
    </section>
    <div class="auth-foot">MOVE WELL. BUILD STEADILY.</div>
  </main>
{:else if screen === 'home'}
  <main class="app-screen home-screen">
    <header class="topbar">
      <div class="brand-lockup compact"><span class="brand-mark">N</span><span>NEON <i>FORM COACH</i></span></div>
      <button class="avatar-button" aria-label="Sign out" title="Sign out" on:click={signOut}>{displayName.slice(0, 1).toUpperCase() || 'N'}</button>
    </header>
    <section class="home-heading">
      <p class="eyebrow">GOOD TO SEE YOU{displayName ? `, ${displayName.toUpperCase()}` : ''}</p>
      <h1>What are we<br />working on?</h1>
      <p class="subtle">Choose a movement to begin your session.</p>
    </section>

    <section class="exercise-list" aria-label="Choose an exercise">
      {#each exercises as exercise}
        <button class:chosen={selectedExercise === exercise.id} class="exercise-option" on:click={() => selectedExercise = exercise.id} aria-pressed={selectedExercise === exercise.id}>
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

    <button class="model-summary" on:click={() => { modelModal = true; refreshModelStatus(); }}>
      <span class="model-icon">✳</span>
      <span><strong>On-device coach</strong><small>{localModel.loaded ? 'Local model ready' : localModel.installed ? 'Model imported · tap to load' : 'Add a GGUF model for AI tips'}</small></span>
      <span class="summary-action">{localModel.loaded ? 'READY' : 'SET UP'}</span>
    </button>

    {#if recentWorkouts.length}
      <section class="recent-session">
        <div><p class="eyebrow">LAST SESSION</p><strong>{recentWorkouts[0].exerciseName}</strong><small>{recentWorkouts[0].reps} reps <span>·</span> {Math.floor(recentWorkouts[0].durationSeconds / 60)} min</small></div>
        <span class="recent-count">{String(recentWorkouts[0].reps).padStart(2, '0')}</span>
      </section>
    {/if}

    <div class="home-action"><button class="button primary wide start-button" on:click={startSession}>Start session <span>→</span></button><p class="camera-hint">Camera runs only while you monitor a set.</p></div>
  </main>
{:else}
  <main class="app-screen monitor-screen">
    <header class="monitor-topbar">
      <button class="back-button" aria-label="End session" on:click={() => stopSession(true)}>←</button>
      <div><span class="exercise-tag">LIVE SESSION</span><strong>{selected.name}</strong></div>
      <span class="recording-indicator"><i></i> LIVE</span>
    </header>

    <section class="camera-stage" aria-label="Live camera monitoring">
      <video bind:this={videoElement} class="camera-video" autoplay muted playsinline></video>
      <canvas bind:this={canvasElement} class="pose-canvas"></canvas>
      {#if !monitorController}<div class="camera-placeholder"><span class="camera-ring">✳</span><strong>{cameraError ? 'Camera not ready' : monitorStatus}</strong><small>{cameraError || 'Allow access to start live pose monitoring.'}</small></div>{/if}
      <div class="camera-badge"><span class="status-dot"></span>{monitorStatus}</div>
    </section>

    {#if cameraError}<div class="session-error" role="alert">{cameraError}</div>{/if}

    <section class="live-stats">
      <div class="rep-stat"><span class="eyebrow">REPS</span><strong>{String(monitorState.reps).padStart(2, '0')}</strong></div>
      <div class="stat-divider"></div>
      <div class="phase-stat"><span class="eyebrow">MOVEMENT</span><strong>{monitorState.phase}</strong><small>{elapsedLabel} elapsed</small></div>
      {#if monitorState.degrees !== null}<div class="angle-stat"><strong>{monitorState.degrees}°</strong><small>joint angle</small></div>{/if}
    </section>

    <section class="cue-strip"><span class="cue-mark">↗</span><div><span class="eyebrow">FORM CUE</span><strong>{monitorState.cue}</strong></div></section>

    {#if coachNote}<section class="coach-note"><span class="model-icon">✳</span><div><span class="eyebrow">LOCAL COACH</span><p>{coachNote}</p></div></section>{/if}
    {#if modelError}<p class="inline-error model-inline-error" role="alert">{modelError}</p>{/if}

    <div class="monitor-actions">
      <button class="button secondary" on:click={askLocalCoach} disabled={coachBusy}>{coachBusy ? 'Thinking…' : '✳  Ask coach'}</button>
      <button class="button finish-button" on:click={() => stopSession(true)}>Finish session</button>
    </div>
    <p class="privacy-note centered"><span class="status-dot"></span> Video is processed on this phone and never saved.</p>
  </main>
{/if}

{#if modelModal}
  <div class="modal-backdrop" role="presentation">
    <dialog open class="model-modal" aria-modal="true" aria-labelledby="model-title">
      <button class="modal-close" aria-label="Close" on:click={() => modelModal = false}>×</button>
      <span class="model-icon large">✳</span>
      <p class="eyebrow">PRIVATE BY DESIGN</p>
      <h2 id="model-title">Local coach model</h2>
      <p class="subtle">Import a chat-compatible GGUF file. The model runs on this phone with llama.cpp; workout tracking works without it.</p>
      {#if localModel.installed}<div class="model-file"><strong>{localModel.fileName || 'Model imported'}</strong><small>{(localModel.sizeBytes / 1024 / 1024).toFixed(0)} MB{localModel.loaded ? ' · loaded in memory' : ''}</small></div>{/if}
      {#if modelProgress}<div class="progress-line"><span style={`width:${modelProgress.percent || 8}%`}></span></div><small class="subtle">{modelProgress.label || 'Importing model…'}</small>{/if}
      {#if modelError}<p class="inline-error" role="alert">{modelError}</p>{/if}
      {#if localModel.loaded}
        <button class="button secondary wide" on:click={unloadModel} disabled={modelBusy}>{modelBusy ? 'Unloading…' : 'Unload model'}</button>
      {:else if localModel.installed}
        <button class="button primary wide" on:click={loadModel} disabled={modelBusy}>{modelBusy ? 'Loading model…' : 'Load local model'}</button>
        <button class="text-button wide modal-secondary" on:click={chooseModel} disabled={modelBusy}>Choose a different GGUF</button>
      {:else}
        <button class="button primary wide" on:click={chooseModel} disabled={modelBusy}>{modelBusy ? 'Importing…' : 'Choose GGUF file'}</button>
      {/if}
      <p class="privacy-note centered"><span class="status-dot"></span> Prompts and camera frames stay on this device.</p>
    </dialog>
  </div>
{/if}
