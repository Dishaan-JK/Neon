<script>
  import { createEventDispatcher } from 'svelte';
  import LiveCameraFrame from './LiveCameraFrame.svelte';
  const dispatch = createEventDispatcher();
  export let selected;
  export let monitorState;
  export let elapsedLabel;
  export let currentSetLeftReps = 0;
  export let currentSetRightReps = 0;
  export let sessionProgress = { phase: 'waiting', currentSet: 1, plannedSets: 3, targetRepsPerSet: 10, repsThisSet: 0, countdownValue: 0, restSeconds: 30 };
  export let isBicepCurl = false;
  export let cameraError = '';
  export let monitorStatus = 'Starting camera';
  export let coachBusy = false;
  export let modelError = '';
  export let modelLoaded = false;
  export let voiceEnabled = true;
  export let voiceStatus = 'loading';
  export let voiceBackend = '';
  export let voiceFallbackReason = '';
  export let voiceProgress = 0;
  export let voiceProgressLabel = '';
  export let voiceError = '';
  export let voicePlaybackStatus = '';
  export let onPoseState = () => {};
  export let onMonitorStatus = () => {};
  export let onCameraError = () => {};

  $: progressPercent = sessionProgress.targetRepsPerSet
    ? Math.min(100, (sessionProgress.repsThisSet / sessionProgress.targetRepsPerSet) * 100)
    : 0;
  $: phaseTitle = ({
    waiting: 'Getting your session ready',
    countdown: 'Starting set',
    active: 'Set in progress',
    rest: 'Rest and recover',
    ready: 'Ready when you are',
    complete: 'Workout complete',
  })[sessionProgress.phase] ?? 'Workout ready';
</script>

<main class="app-screen monitor-screen">
  <header class="monitor-topbar">
    <button class="back-button" aria-label="End session" on:click={() => dispatch('finish')}>←</button>
    <div class="monitor-title"><span class="exercise-tag">LIVE SESSION</span><strong>{selected.name}</strong></div>
    <div class="monitor-header-actions">
      {#if modelLoaded}<span class="model-loaded-indicator" role="status"><span class="status-dot"></span>MODEL LOADED</span>{/if}
      <span class="recording-indicator"><i></i> LIVE</span>
    </div>
  </header>

  <div class="session-grid">
    <LiveCameraFrame exerciseId={selected.id} {cameraError} {monitorStatus} onState={onPoseState} onStatus={onMonitorStatus} onError={onCameraError} />
    <div class="session-details">
      {#if cameraError}<div class="session-error" role="alert">{cameraError}</div>{/if}
      <section class="live-stats">
        <div class="phase-stat"><span class="eyebrow">MOVEMENT</span><strong>{monitorState.phase}</strong><small>{elapsedLabel} elapsed</small></div>
        {#if monitorState.degrees !== null}<div class="angle-stat"><strong>{monitorState.degrees}°</strong><small>joint angle</small></div>{/if}
      </section>
      <section class="cue-strip"><span class="cue-mark">↗</span><div><span class="eyebrow">FORM CUE</span><strong>{monitorState.cue}</strong></div></section>
      {#if modelError}<p class="inline-error model-inline-error" role="alert">{modelError}</p>{/if}

      <section class="workout-progress" aria-label="Workout set progress" aria-live="polite">
        <div class="workout-progress-heading">
          <div><span class="eyebrow">SET {sessionProgress.currentSet} OF {sessionProgress.plannedSets}</span><strong>{phaseTitle}</strong></div>
          {#if sessionProgress.phase === 'countdown'}<span class="countdown-number">{sessionProgress.countdownValue}</span>{/if}
          {#if sessionProgress.phase === 'rest'}<span class="rest-clock">{sessionProgress.restSeconds}<small> sec</small></span>{/if}
        </div>
        <div class="progress-track" role="progressbar" aria-label="Reps completed in current set" aria-valuemin="0" aria-valuemax={sessionProgress.targetRepsPerSet} aria-valuenow={sessionProgress.repsThisSet}>
          <span style={`width:${progressPercent}%`}></span>
        </div>
        <div class="workout-progress-footer">
          <span><strong>{String(sessionProgress.repsThisSet).padStart(2, '0')}</strong> / {sessionProgress.targetRepsPerSet} reps</span>
          <span>{sessionProgress.completedSets} completed</span>
        </div>
        {#if sessionProgress.phase === 'ready'}
          <button class="button primary wide ready-button" on:click={() => dispatch('ready')}>Ready for next set <span>→</span></button>
        {:else if sessionProgress.phase === 'waiting'}
          <div class="voice-loading" role="status">
            <div><span class="status-dot"></span>{voiceStatus === 'ready' ? `${voiceBackend === 'clips' ? 'Local' : voiceBackend === 'webgpu' ? 'GPU' : voiceBackend === 'system' ? 'Device' : 'CPU'} voice ready · waiting for camera tracking` : voiceStatus === 'error' ? 'Voice could not load' : voiceStatus === 'off' ? 'Voice is off for this session' : `Loading voice${voiceProgressLabel ? ` · ${voiceProgressLabel}` : ''}${voiceProgress ? ` · ${voiceProgress}%` : ''}`}</div>
            {#if voiceError}<small>{voiceError}</small>{/if}
            {#if voiceStatus === 'loading' || voiceStatus === 'error'}<button class="text-button" on:click={() => dispatch('continueSilent')}>Continue without voice</button>{/if}
          </div>
        {:else if sessionProgress.phase === 'rest'}
          <p class="rest-instruction">Set complete. Take a break for 30 seconds.</p>
        {:else if sessionProgress.phase === 'complete'}
          <p class="rest-instruction">All {sessionProgress.plannedSets} sets are complete. Finish when you are ready.</p>
        {/if}
      </section>

      {#if isBicepCurl}
        <section class="arm-progress" aria-label="Arm rep counts this set">
          <div><span class="eyebrow">LEFT ARM · THIS SET</span><strong>{String(currentSetLeftReps).padStart(2, '0')}</strong></div>
          <div><span class="eyebrow">RIGHT ARM · THIS SET</span><strong>{String(currentSetRightReps).padStart(2, '0')}</strong></div>
        </section>
      {/if}

      {#if voiceStatus === 'error' && sessionProgress.phase !== 'waiting' && voiceError}<p class="inline-error" role="status">Voice unavailable: {voiceError}</p>{/if}
      {#if voicePlaybackStatus}<p class="voice-playback-status" role="status" aria-live="polite">{voicePlaybackStatus}</p>{/if}
      <div class="monitor-actions">
        <button class="button secondary voice-toggle" aria-pressed={!voiceEnabled} on:click={() => dispatch('voiceToggle')}>{voiceEnabled ? `Voice on · ${voiceStatus === 'ready' ? (voiceBackend === 'clips' ? 'Local' : voiceBackend === 'webgpu' ? 'GPU' : voiceBackend === 'system' ? 'Device' : 'CPU') : voiceStatus === 'error' ? 'Unavailable' : 'Loading'} · Mute` : 'Voice off · Unmute'}</button>
        <button class="button secondary" on:click={() => dispatch('voiceTest')} disabled={!voiceEnabled || voiceStatus !== 'ready'}>Test voice</button>
        <button class="button secondary" on:click={() => dispatch('ask')} disabled={coachBusy}>{coachBusy ? 'Thinking…' : '✳  Ask coach'}</button>
        <button class="button finish-button" on:click={() => dispatch('finish')}>Finish session</button>
      </div>
      <p class="privacy-note centered"><span class="status-dot"></span>{voiceFallbackReason ? `Voice fallback: ${voiceFallbackReason}` : 'Workout video and pre-rendered voice clips stay on this device.'}</p>
    </div>
  </div>
</main>
