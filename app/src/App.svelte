<script>
  import { onDestroy, onMount } from 'svelte';
  import AuthView from './lib/components/AuthView.svelte';
  import CoachChat from './lib/components/CoachChat.svelte';
  import HistoryModal from './lib/components/HistoryModal.svelte';
  import HomeView from './lib/components/HomeView.svelte';
  import LiveSession from './lib/components/LiveSession.svelte';
  import { askCoach, loadCoachModel, unloadCoachModel } from './lib/coach-client.js';
  import { createProfile, getProfileState, signIn, signOut } from './lib/profile-store.js';
  import { getModelFile, getModelStatus, importModel, removeModel } from './lib/model-store.js';
  import { saveWorkout, listWorkouts } from './lib/workout-store.js';
  import { createWorkoutSession, validatePrescription } from './lib/workout-session.js';
  import { createVoiceClient } from './lib/voice-client.js';
  import { applyTheme, readTheme } from './lib/theme-store.js';

  const exercises = [
    { id: 'curl', name: 'Bicep curls', detail: 'Keep your body still', tag: 'ARMS', icon: 'curl' },
    { id: 'squat', name: 'Squats', detail: 'Turn side-on to the camera', tag: 'LEGS', icon: 'squat' },
    { id: 'tricep', name: 'Seated overhead tricep extension', detail: 'Keep one arm above your head', tag: 'ARMS', icon: 'tricep' },
  ];

  let screen = 'auth';
  let authMode = 'login';
  let hasAccount = false;
  let displayName = '';
  let theme = readTheme();
  let authError = '';
  let authBusy = false;
  let homeNotice = '';
  let selectedExercise = 'curl';
  let selected;
  let cameraError = '';
  let monitorStatus = 'Starting camera';
  let monitorState = { reps: 0, leftReps: 0, rightReps: 0, phase: 'Get ready', cue: 'Stand where your full movement is visible', degrees: null };
  let leftRepsAtSetStart = 0;
  let rightRepsAtSetStart = 0;
  let plannedSets = 3;
  let repsPerSet = 10;
  let workoutSession;
  let sessionProgress = { phase: 'waiting', currentSet: 1, plannedSets: 3, targetRepsPerSet: 10, repsThisSet: 0, totalReps: 0, completedSets: 0, countdownValue: 0, restSeconds: 30 };
  let cameraReady = false;
  let voiceReady = false;
  let voiceClient;
  let voiceEnabled = true;
  let voiceStatus = 'idle';
  let voiceBackend = '';
  let voiceFallbackReason = '';
  let voiceProgress = 0;
  let voiceProgressLabel = '';
  let voiceError = '';
  let voicePlaybackStatus = '';
  let lastSpokenCountdown = 0;
  let sessionRunId = 0;
  let sessionStartedAt = 0;
  let elapsedSeconds = 0;
  let timer;
  let finishingSession = false;
  let localModel = { installed: false, loaded: false, fileName: '', sizeBytes: 0 };
  let modelModal = false;
  let modelBusy = false;
  let modelProgress = null;
  let modelError = '';
  let coachOpen = false;
  let coachMessages = [];
  let coachError = '';
  let coachBusy = false;
  let coachRequestId = 0;
  let recentWorkouts = [];
  let historyModal = false;
  let modelInput;

  $: selected = exercises.find((exercise) => exercise.id === selectedExercise) ?? exercises[0];
  $: currentSetLeftReps = Math.max(0, (monitorState.leftReps ?? 0) - leftRepsAtSetStart);
  $: currentSetRightReps = Math.max(0, (monitorState.rightReps ?? 0) - rightRepsAtSetStart);
  $: elapsedLabel = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`;
  $: coachContext = {
    exerciseId: selected.id,
    exerciseName: selected.name,
    totalReps: sessionProgress.totalReps ?? 0,
    completedSets: sessionProgress.completedSets ?? 0,
    plannedSets: sessionProgress.plannedSets ?? plannedSets,
    targetRepsPerSet: sessionProgress.targetRepsPerSet ?? repsPerSet,
    currentSet: sessionProgress.currentSet ?? 1,
    repsThisSet: sessionProgress.repsThisSet ?? 0,
    setReps: sessionProgress.phase === 'active' && sessionProgress.repsThisSet > 0
      ? [...(sessionProgress.completedSetReps ?? []), sessionProgress.repsThisSet]
      : [...(sessionProgress.completedSetReps ?? [])],
    leftArmReps: currentSetLeftReps,
    rightArmReps: currentSetRightReps,
    averagePace: elapsedSeconds > 0 ? Number(((sessionProgress.totalReps ?? 0) * 60 / elapsedSeconds).toFixed(1)) : null,
    phase: sessionProgress.phase,
    elapsedSeconds,
    elapsedLabel,
    cue: monitorState.cue,
  };

  onMount(() => {
    window.__neonHandleBack = () => {
      if (modelModal) { modelModal = false; return true; }
      if (coachOpen) { closeCoach(); return true; }
      if (screen === 'monitor') { void stopSession(true); return true; }
      return false;
    };
    void initialize();
    return () => { delete window.__neonHandleBack; };
  });

  onDestroy(() => {
    clearInterval(timer);
    voiceClient?.dispose();
  });

  async function initialize() {
    try {
      const profile = await getProfileState();
      hasAccount = profile.hasAccount;
      displayName = profile.displayName;
      if (profile.authenticated) screen = 'home';
      else if (!hasAccount) authMode = 'register';
      if (profile.authenticated) recentWorkouts = await listWorkouts();
      await refreshModelStatus();
    } catch (error) {
      authError = error.message || 'Browser storage could not be opened.';
    }
  }

  async function refreshModelStatus() {
    try { localModel = { ...(await getModelStatus()), loaded: localModel.loaded }; }
    catch (error) { modelError = error.message || 'Model storage could not be opened.'; }
  }

  async function submitAuth(event) {
    const { name, pin } = event.detail;
    authBusy = true;
    authError = '';
    try {
      const profile = authMode === 'register' ? await createProfile(name, pin) : await signIn(pin);
      displayName = profile.displayName;
      hasAccount = true;
      recentWorkouts = await listWorkouts();
      await refreshModelStatus();
      screen = 'home';
    } catch (error) {
      authError = error.message || 'The local profile could not be opened.';
    } finally {
      authBusy = false;
    }
  }

  async function signOutUser() {
    if (localModel.loaded) await unloadModel();
    try {
      await signOut();
      displayName = '';
      authMode = 'login';
      screen = 'auth';
    } catch (error) {
      homeNotice = error.message || 'Could not sign out of this local profile.';
    }
  }

  function changeTheme(event) {
    theme = applyTheme(event.detail.theme);
  }

  function startSession() {
    try {
      ({ plannedSets, targetRepsPerSet: repsPerSet } = validatePrescription(plannedSets, repsPerSet));
    } catch (error) {
      homeNotice = error.message;
      return;
    }
    cameraError = '';
    homeNotice = '';
    closeCoach();
    modelError = '';
    monitorStatus = 'Requesting camera access';
    monitorState = { reps: 0, leftReps: 0, rightReps: 0, phase: 'Get ready', cue: 'Stand where your full movement is visible', degrees: null };
    workoutSession = createWorkoutSession(plannedSets, repsPerSet);
    sessionProgress = workoutSession.snapshot();
    leftRepsAtSetStart = 0;
    rightRepsAtSetStart = 0;
    cameraReady = false;
    voiceReady = false;
    voiceEnabled = true;
    voiceStatus = 'loading';
    voiceBackend = '';
    voiceFallbackReason = '';
    voiceProgress = 0;
    voiceProgressLabel = '';
    voiceError = '';
    voicePlaybackStatus = 'Voice output has not been checked in this session.';
    lastSpokenCountdown = 0;
    const runId = ++sessionRunId;
    sessionStartedAt = 0;
    elapsedSeconds = 0;
    clearInterval(timer);
    screen = 'monitor';
    voiceClient?.dispose();
    const client = makeVoiceClient(runId);
    voiceClient = client;
    const audioReadyPromise = client.activateAudio();
    audioReadyPromise.then((ready) => {
      if (runId === sessionRunId && voiceClient === client && !ready) {
        voiceStatus = 'error';
        voiceError = 'Audio playback is unavailable in this browser. Continue without voice.';
      }
    });
    client.initialize().then(async ({ backend, fallbackReason }) => {
      if (runId !== sessionRunId || voiceClient !== client) return;
      if (!(await audioReadyPromise)) {
        voiceStatus = 'error';
        voiceError = 'Audio playback is unavailable in this browser. Continue without voice.';
        return;
      }
      voiceBackend = backend;
      voiceFallbackReason = fallbackReason;
      voiceReady = true;
      voiceStatus = 'ready';
      maybeBeginWorkout();
    }).catch((error) => {
      if (runId !== sessionRunId || voiceClient !== client) return;
      voiceStatus = 'error';
      voiceError = error.message || 'Local voice clips could not be loaded. Reinstall the app or continue without voice.';
    });
  }

  async function stopSession(save = true) {
    if (finishingSession) return;
    finishingSession = true;
    clearInterval(timer);
    sessionRunId += 1;
    closeCoach();
    voiceClient?.dispose();
    voiceClient = undefined;
    if (save && sessionStartedAt) {
      const result = workoutSession?.result() ?? { plannedSets, targetRepsPerSet: repsPerSet, completedSets: 0, totalReps: 0, setReps: [], completed: false };
      try {
        const durationSeconds = Math.max(1, Math.floor((Date.now() - sessionStartedAt) / 1000));
        await saveWorkout({
          exerciseId: selectedExercise,
          exerciseName: selected.name,
          reps: result.totalReps,
          sets: result.completedSets,
          plannedSets: result.plannedSets,
          targetRepsPerSet: result.targetRepsPerSet,
          setReps: result.setReps,
          completed: result.completed,
          leftReps: monitorState.leftReps ?? null,
          rightReps: monitorState.rightReps ?? null,
          durationSeconds,
        });
        recentWorkouts = await listWorkouts();
        homeNotice = 'Workout saved on this browser.';
      } catch (error) {
        homeNotice = `Session ended with ${result.totalReps} reps and ${result.completedSets}/${result.plannedSets} sets completed, but it could not be saved: ${error.message}`;
      }
    }
    sessionStartedAt = 0;
    workoutSession = undefined;
    voiceStatus = 'idle';
    voiceBackend = '';
    voiceFallbackReason = '';
    if (screen === 'monitor') screen = 'home';
    finishingSession = false;
  }

  function makeVoiceClient(runId) {
    let client;
    client = createVoiceClient({
      onProgress: ({ progress, stage }) => {
        if (runId === sessionRunId && voiceClient === client) {
          voiceProgress = Math.round(progress * 100);
          voiceProgressLabel = stage || '';
        }
      },
      onBackend: ({ backend, fallbackReason }) => {
        if (runId !== sessionRunId || voiceClient !== client) return;
        voiceBackend = backend;
        voiceFallbackReason = fallbackReason || '';
      },
      onError: (message) => {
        if (runId !== sessionRunId || voiceClient !== client) return;
        voiceError = message;
        voicePlaybackStatus = `Voice output failed: ${message}`;
        if (voiceStatus === 'ready') voiceStatus = 'error';
      },
      onPlayback: (event) => {
        if (runId !== sessionRunId || voiceClient !== client) return;
        const backendLabel = event.backend === 'clips' ? 'local voice clips' : event.backend === 'webgpu' ? 'GPU' : event.backend === 'system' ? 'device voice' : 'CPU';
        if (event.stage === 'audio-ready') {
          voicePlaybackStatus = `Voice clip ready · ${event.durationSeconds.toFixed(1)} sec · peak ${event.peak}`;
        } else if (event.stage === 'started') {
          voicePlaybackStatus = `Audio sent to playback · ${backendLabel}`;
        } else if (event.stage === 'finished') {
          voicePlaybackStatus = 'Audio playback finished.';
        } else if (event.stage === 'system-requested') {
          voicePlaybackStatus = 'Device speech request started.';
        }
      },
    });
    return client;
  }

  async function testVoice() {
    const client = voiceClient;
    const runId = sessionRunId;
    if (!client || !voiceEnabled || voiceStatus !== 'ready') return;
    voicePlaybackStatus = 'Starting voice check…';
    if (!(await client.activateAudio())) {
      if (runId === sessionRunId && voiceClient === client) {
        voicePlaybackStatus = 'Audio playback is blocked. Check the system output, then retry.';
      }
      return;
    }
    if (runId !== sessionRunId || voiceClient !== client) return;
    client.say('Set complete! Take a break for 30 seconds. Great work!');
  }

  function maybeBeginWorkout() {
    if (!workoutSession || !cameraReady || !voiceReady || sessionProgress.phase !== 'waiting') return;
    const now = Date.now();
    sessionStartedAt = now;
    clearInterval(timer);
    timer = setInterval(() => {
      const tickAt = Date.now();
      const seconds = Math.floor((tickAt - sessionStartedAt) / 1000);
      if (seconds !== elapsedSeconds) elapsedSeconds = seconds;
      if (!workoutSession || screen !== 'monitor') return;
      applySessionEvents(workoutSession.tick(tickAt));
    }, 100);
    applySessionEvents(workoutSession.begin(now, monitorState.reps));
  }

  function applySessionEvents(events = []) {
    if (!workoutSession) return;
    for (const event of events) {
      if (event.type === 'rep' && voiceEnabled) voiceClient?.say(`${event.count}!`);
      if (event.type === 'set-complete' && voiceEnabled) {
        voiceClient?.say(event.finalSet
          ? 'Set complete! Workout complete. Great work!'
          : 'Set complete! Take a break for 30 seconds. Great work!');
      }
      if (event.type === 'set-started') {
        leftRepsAtSetStart = monitorState.leftReps ?? 0;
        rightRepsAtSetStart = monitorState.rightReps ?? 0;
      }
    }
    sessionProgress = workoutSession.snapshot(Date.now());
    if (sessionProgress.phase === 'countdown') {
      if (sessionProgress.countdownValue && sessionProgress.countdownValue !== lastSpokenCountdown) {
        if (voiceEnabled) voiceClient?.say(`${sessionProgress.countdownValue}!`);
        lastSpokenCountdown = sessionProgress.countdownValue;
      }
    } else {
      lastSpokenCountdown = 0;
    }
  }

  function handlePoseState(state) {
    monitorState = state;
    if (sessionProgress.phase !== 'active') {
      leftRepsAtSetStart = state.leftReps ?? 0;
      rightRepsAtSetStart = state.rightReps ?? 0;
    }
    if (workoutSession) applySessionEvents(workoutSession.observeReps(state.reps, Date.now()));
  }

  function handleMonitorStatus(status) {
    monitorStatus = status;
    if (status.startsWith('Monitoring on this device')) {
      cameraReady = true;
      maybeBeginWorkout();
    }
  }

  function continueWithoutVoice() {
    voiceClient?.dispose();
    voiceClient = undefined;
    voiceReady = true;
    voiceEnabled = false;
    voiceStatus = 'off';
    voiceBackend = '';
    voiceFallbackReason = '';
    if (!voiceError) voiceError = 'Speech is off for this session.';
    maybeBeginWorkout();
  }

  function toggleVoice() {
    if (voiceEnabled) {
      voiceEnabled = false;
      voiceClient?.setMuted(true);
      return;
    }
    voiceEnabled = true;
    voiceError = '';
    if (voiceClient) {
      const client = voiceClient;
      const runId = sessionRunId;
      client.activateAudio().then((ready) => {
        if (runId !== sessionRunId || voiceClient !== client || ready) return;
        voiceEnabled = false;
        voiceStatus = 'error';
        voiceError = 'Audio playback is unavailable in this browser.';
        client.setMuted(true);
      });
      voiceClient.setMuted(false);
      return;
    }
    const runId = sessionRunId;
    voiceStatus = 'loading';
    voiceProgress = 0;
    voiceProgressLabel = '';
    const client = makeVoiceClient(runId);
    voiceClient = client;
    const audioReadyPromise = client.activateAudio();
    audioReadyPromise.then((ready) => {
      if (runId === sessionRunId && voiceClient === client && !ready) {
        voiceStatus = 'error';
        voiceError = 'Audio playback is unavailable in this browser.';
      }
    });
    client.initialize().then(async ({ backend, fallbackReason }) => {
      if (runId !== sessionRunId || voiceClient !== client) return;
      if (!(await audioReadyPromise)) {
        voiceEnabled = false;
        voiceStatus = 'error';
        voiceError = 'Audio playback is unavailable in this browser.';
        client.setMuted(true);
        return;
      }
      voiceBackend = backend;
      voiceFallbackReason = fallbackReason;
      voiceReady = true;
      voiceStatus = 'ready';
      maybeBeginWorkout();
    }).catch((error) => {
      if (runId !== sessionRunId || voiceClient !== client) return;
      voiceEnabled = false;
      voiceStatus = 'error';
      voiceError = error.message || 'Local voice clips could not be loaded.';
    });
  }

  function readyForNextSet() {
    if (!workoutSession || sessionProgress.phase !== 'ready') return;
    voiceClient?.activateAudio();
    applySessionEvents(workoutSession.readyForNextSet(Date.now(), monitorState.reps));
  }

  function openCoach() {
    coachOpen = true;
    coachError = '';
    coachMessages = [];
    if (!localModel.loaded) return;
    const conversation = [{ role: 'user', content: 'Review my workout so far. Assess the reps, sets compared with the plan, and elapsed time, then suggest one next step.' }];
    coachMessages = conversation;
    const requestId = ++coachRequestId;
    void requestCoachReply(conversation, { ...coachContext }, requestId);
  }

  function closeCoach() {
    coachOpen = false;
    coachBusy = false;
    coachRequestId += 1;
  }

  async function requestCoachReply(conversation, context, requestId) {
    coachBusy = true;
    coachError = '';
    try {
      const answer = await askCoach({ context, messages: conversation });
      if (requestId === coachRequestId && coachOpen) coachMessages = [...conversation, { role: 'assistant', content: answer }];
    } catch (error) {
      if (requestId === coachRequestId && coachOpen) {
        coachError = error.message || 'The local coach could not answer.';
        if (error.workerStopped) localModel = { ...localModel, loaded: false };
      }
    } finally {
      if (requestId === coachRequestId) coachBusy = false;
    }
  }

  function sendCoachMessage(event) {
    const content = String(event.detail?.message ?? '').trim();
    if (!content || coachBusy || !localModel.loaded) return;
    const conversation = [...coachMessages, { role: 'user', content }];
    coachMessages = conversation;
    const requestId = ++coachRequestId;
    void requestCoachReply(conversation, { ...coachContext }, requestId);
  }

  function openCoachModelSetup() {
    closeCoach();
    modelModal = true;
    modelError = '';
    void refreshModelStatus();
  }

  function chooseModel() { modelInput?.click(); }

  async function importSelectedModel(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    modelBusy = true;
    modelError = '';
    modelProgress = { percent: 2, label: 'Opening selected model' };
    try {
      if (localModel.loaded && !(await unloadModel())) throw new Error('Unload the current model before replacing it.');
      localModel = await importModel(file, (progress) => { modelProgress = progress; });
      modelProgress = null;
    } catch (error) {
      modelError = error.message || 'The model could not be imported.';
      modelProgress = null;
    } finally {
      modelBusy = false;
    }
  }

  async function loadModel() {
    modelBusy = true;
    modelError = '';
    modelProgress = { percent: 20, label: 'Preparing the browser inference runtime' };
    try {
      const file = await getModelFile();
      await loadCoachModel(file, (label) => { modelProgress = { percent: 72, label }; });
      localModel = { ...localModel, loaded: true };
      modelProgress = null;
    } catch (error) {
      modelError = error.message || 'The model could not be loaded on this device.';
      modelProgress = null;
    } finally {
      modelBusy = false;
    }
  }

  async function unloadModel() {
    modelBusy = true;
    modelError = '';
    try {
      await unloadCoachModel();
      localModel = { ...localModel, loaded: false };
      return true;
    } catch (error) {
      modelError = error.message || 'The model could not be unloaded.';
      return false;
    } finally {
      modelBusy = false;
    }
  }

  async function deleteModel() {
    if (localModel.loaded && !(await unloadModel())) return;
    try {
      await removeModel();
      localModel = { installed: false, loaded: false, fileName: '', sizeBytes: 0 };
    } catch (error) {
      modelError = error.message || 'The imported model could not be removed.';
    }
  }
</script>

<svelte:head>
  <meta name="color-scheme" content={theme} />
</svelte:head>

{#if screen === 'auth'}
  <AuthView {authMode} {hasAccount} {authError} busy={authBusy} on:submit={submitAuth} on:toggle={() => { authMode = authMode === 'register' ? 'login' : 'register'; authError = ''; }} />
{:else if screen === 'home'}
  <HomeView {displayName} {exercises} {selectedExercise} {recentWorkouts} {homeNotice} model={localModel} {theme} bind:plannedSets bind:repsPerSet on:themechange={changeTheme} on:choose={(event) => selectedExercise = event.detail.id} on:start={startSession} on:signout={signOutUser} on:openhistory={() => historyModal = true} on:openmodel={() => { modelModal = true; modelError = ''; void refreshModelStatus(); }} />
{:else}
  <LiveSession {selected} {monitorState} {elapsedLabel} {cameraError} {monitorStatus} {coachBusy} {modelError} {currentSetLeftReps} {currentSetRightReps} {sessionProgress} {voiceEnabled} {voiceStatus} {voiceBackend} {voiceFallbackReason} {voiceProgress} {voiceProgressLabel} {voiceError} {voicePlaybackStatus} isBicepCurl={selected.id === 'curl'} modelLoaded={localModel.loaded} onPoseState={handlePoseState} onMonitorStatus={handleMonitorStatus} onCameraError={(error) => { cameraError = error; monitorStatus = 'Camera unavailable'; cameraReady = false; }} on:ready={readyForNextSet} on:continueSilent={continueWithoutVoice} on:voiceToggle={toggleVoice} on:voiceTest={testVoice} on:finish={() => stopSession(true)} on:ask={openCoach} />
{/if}

{#if modelModal}
  <div class="modal-backdrop" role="presentation" on:click={(event) => { if (event.target === event.currentTarget) modelModal = false; }}>
    <dialog open class="model-modal" aria-modal="true" aria-labelledby="model-title">
      <button class="modal-close" aria-label="Close" on:click={() => modelModal = false}>×</button>
      <span class="model-icon large">✳</span>
      <p class="eyebrow">PRIVATE BY DESIGN</p>
      <h2 id="model-title">Local coach model</h2>
      <p class="subtle">Import a chat-compatible GGUF. It runs in your browser using WebAssembly; the coach receives exercise, reps, and the current form cue, never camera frames.</p>
      {#if localModel.installed}<div class="model-file"><strong>{localModel.fileName || 'Model imported'}</strong><small>{(localModel.sizeBytes / 1024 / 1024).toFixed(0)} MB{localModel.loaded ? ' · loaded in memory' : ' · saved in this browser'}</small></div>{/if}
      {#if modelProgress}<div class="progress-line"><span style={`width:${modelProgress.percent || 12}%`}></span></div><small class="subtle">{modelProgress.label || 'Working with local model…'}</small>{/if}
      {#if modelError}<p class="inline-error" role="alert">{modelError}</p>{/if}
      {#if localModel.loaded}
        <button class="button secondary wide" on:click={unloadModel} disabled={modelBusy}>{modelBusy ? 'Unloading…' : 'Unload model'}</button>
      {:else if localModel.installed}
        <button class="button primary wide" on:click={loadModel} disabled={modelBusy}>{modelBusy ? 'Loading model…' : 'Load local model'}</button>
        <button class="text-button wide modal-secondary" on:click={chooseModel} disabled={modelBusy}>Choose a different GGUF</button>
        <button class="text-button wide modal-secondary remove-model" on:click={deleteModel} disabled={modelBusy}>Remove imported model</button>
      {:else}
        <button class="button primary wide" on:click={chooseModel} disabled={modelBusy}>{modelBusy ? 'Importing…' : 'Choose GGUF file'}</button>
      {/if}
      <p class="privacy-note centered"><span class="status-dot"></span> Prompts and model stay on this device.</p>
      <input bind:this={modelInput} class="visually-hidden" type="file" accept=".gguf,application/octet-stream" aria-label="Choose GGUF model file" on:change={importSelectedModel} />
    </dialog>
  </div>
{/if}

{#if historyModal}
  <HistoryModal workouts={recentWorkouts} on:close={() => historyModal = false} />
{/if}

{#if coachOpen}
  <CoachChat {coachContext} {coachMessages} {coachBusy} {coachError} modelLoaded={localModel.loaded} on:send={sendCoachMessage} on:close={closeCoach} on:setupmodel={openCoachModelSetup} />
{/if}
