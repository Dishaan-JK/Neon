<script>
  import { onDestroy, onMount } from 'svelte';
  import HomeView from './lib/components/HomeView.svelte';
  import LiveSession from './lib/components/LiveSession.svelte';
  import HistoryModal from './lib/components/HistoryModal.svelte';
  import { listWorkouts, saveWorkout } from './lib/workout-store.js';
  import { createWorkoutSession, validatePrescription } from './lib/workout-session.js';
  import { createVoiceClient } from './lib/voice-client.js';
  import { applyTheme, readTheme } from './lib/theme-store.js';

  const exercises = [
    { id: 'curl', name: 'Bicep curls', detail: 'Keep your body still', tag: 'ARMS', icon: 'curl' },
    { id: 'squat', name: 'Squats', detail: 'Turn side-on to the camera', tag: 'LEGS', icon: 'squat' },
  ];
  let screen = 'home', selectedExercise = 'curl', selected, theme = readTheme();
  let plannedSets = 3, repsPerSet = 10, recentWorkouts = [], notice = '';
  let monitorState = { reps: 0, leftReps: 0, rightReps: 0, phase: 'Get ready', cue: 'Stand where your full movement is visible', degrees: null };
  let sessionProgress = { phase: 'waiting', currentSet: 1, plannedSets: 3, targetRepsPerSet: 10, repsThisSet: 0, totalReps: 0, completedSets: 0, countdownValue: 0, restSeconds: 30 };
  let cameraError = '', monitorStatus = 'Requesting camera access', voiceEnabled = true, voiceReady = false;
  let voiceClient, workoutSession, timer, sessionStartedAt = 0, elapsedSeconds = 0, finishing = false;
  let leftRepsAtSetStart = 0, rightRepsAtSetStart = 0, historyOpen = false, lastSpokenCountdown = 0;
  $: selected = exercises.find((item) => item.id === selectedExercise) ?? exercises[0];
  $: elapsedLabel = `${String(Math.floor(elapsedSeconds / 60)).padStart(2, '0')}:${String(elapsedSeconds % 60).padStart(2, '0')}`;
  $: currentSetLeftReps = Math.max(0, (monitorState.leftReps ?? 0) - leftRepsAtSetStart);
  $: currentSetRightReps = Math.max(0, (monitorState.rightReps ?? 0) - rightRepsAtSetStart);
  onMount(() => { applyTheme(theme); listWorkouts().then((items) => recentWorkouts = items).catch(() => {}); window.__neonHandleBack = () => screen === 'monitor' ? (void stopSession(true), true) : false; });
  onDestroy(() => { clearInterval(timer); voiceClient?.dispose(); delete window.__neonHandleBack; });

  function setTheme() { theme = applyTheme(theme === 'dark' ? 'light' : 'dark'); }
  function startSession() {
    try { ({ plannedSets, targetRepsPerSet: repsPerSet } = validatePrescription(plannedSets, repsPerSet)); }
    catch (error) { notice = error.message; return; }
    notice = ''; cameraError = ''; monitorStatus = 'Requesting camera access';
    monitorState = { reps: 0, leftReps: 0, rightReps: 0, phase: 'Get ready', cue: 'Stand where your full movement is visible', degrees: null };
    workoutSession = createWorkoutSession(plannedSets, repsPerSet); sessionProgress = workoutSession.snapshot();
    leftRepsAtSetStart = rightRepsAtSetStart = 0; voiceReady = false; voiceEnabled = true; sessionStartedAt = 0; elapsedSeconds = 0; lastSpokenCountdown = 0;
    clearInterval(timer); voiceClient?.dispose(); voiceClient = createVoiceClient({ onError: () => {} });
    const audioReady = voiceClient.activateAudio(); screen = 'monitor';
    voiceClient.initialize().then(async () => { voiceReady = await audioReady; if (!voiceReady) voiceEnabled = false; beginWhenReady(); }).catch(() => { voiceReady = true; voiceEnabled = false; beginWhenReady(); });
  }
  function beginWhenReady() {
    if (!workoutSession || !voiceReady || !monitorStatus.startsWith('Monitoring on this device') || sessionStartedAt) return;
    const now = Date.now(); sessionStartedAt = now;
    timer = setInterval(() => { elapsedSeconds = Math.floor((Date.now() - sessionStartedAt) / 1000); events(workoutSession.tick(Date.now())); }, 100);
    events(workoutSession.begin(now, monitorState.reps));
  }
  function events(list = []) {
    for (const event of list) {
      if (voiceEnabled && event.type === 'rep') voiceClient?.say(`${event.count}!`);
      if (voiceEnabled && event.type === 'set-complete') voiceClient?.say(event.finalSet ? 'Set complete! Workout complete. Great work!' : 'Set complete! Take a break for 30 seconds. Great work!');
      if (event.type === 'set-started') { leftRepsAtSetStart = monitorState.leftReps ?? 0; rightRepsAtSetStart = monitorState.rightReps ?? 0; }
    }
    sessionProgress = workoutSession?.snapshot(Date.now()) ?? sessionProgress;
    if (sessionProgress.phase === 'countdown' && voiceEnabled && sessionProgress.countdownValue !== lastSpokenCountdown) voiceClient?.say(`${sessionProgress.countdownValue}!`);
    lastSpokenCountdown = sessionProgress.phase === 'countdown' ? sessionProgress.countdownValue : 0;
  }
  function pose(state) { monitorState = state; if (sessionProgress.phase !== 'active') { leftRepsAtSetStart = state.leftReps ?? 0; rightRepsAtSetStart = state.rightReps ?? 0; } events(workoutSession?.observeReps(state.reps, Date.now())); }
  function status(value) { monitorStatus = value; beginWhenReady(); }
  function readyNext() { events(workoutSession?.readyForNextSet(Date.now(), monitorState.reps)); }
  async function stopSession(save = true) {
    if (finishing) return; finishing = true; clearInterval(timer); voiceClient?.dispose(); voiceClient = undefined;
    if (save && sessionStartedAt) {
      const result = workoutSession.result();
      try { await saveWorkout({ exerciseId: selectedExercise, exerciseName: selected.name, reps: result.totalReps, sets: result.completedSets, ...result, leftReps: monitorState.leftReps, rightReps: monitorState.rightReps, durationSeconds: Math.max(1, elapsedSeconds) }); recentWorkouts = await listWorkouts(); notice = 'Workout saved on this browser.'; }
      catch (error) { notice = `Workout ended but could not be saved: ${error.message}`; }
    }
    sessionStartedAt = 0; workoutSession = undefined; screen = 'home'; finishing = false;
  }
</script>

<svelte:head><meta name="color-scheme" content={theme} /></svelte:head>
{#if screen === 'home'}
  <HomeView {exercises} bind:selectedExercise bind:plannedSets bind:repsPerSet {recentWorkouts} {notice} {theme} on:themechange={setTheme} on:start={startSession} on:openhistory={() => historyOpen = true} />
{:else}
  <LiveSession {selected} {monitorState} {elapsedLabel} {cameraError} {monitorStatus} {sessionProgress} {voiceEnabled} {currentSetLeftReps} {currentSetRightReps} onPoseState={pose} onMonitorStatus={status} onCameraError={(error) => cameraError = error} on:ready={readyNext} on:voiceToggle={() => { voiceEnabled = !voiceEnabled; voiceClient?.setMuted(!voiceEnabled); }} on:finish={() => stopSession(true)} />
{/if}
{#if historyOpen}<HistoryModal workouts={recentWorkouts} on:close={() => historyOpen = false} />{/if}
