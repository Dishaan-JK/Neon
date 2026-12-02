<script>
  import { afterUpdate, createEventDispatcher } from 'svelte';

  const dispatch = createEventDispatcher();
  export let coachContext = {};
  export let coachMessages = [];
  export let coachBusy = false;
  export let coachError = '';
  export let modelLoaded = false;

  let draft = '';
  let messagesElement;
  let lastMessageSignature = '';

  $: setBreakdown = coachContext.setReps?.length ? coachContext.setReps.join(' · ') : 'No reps yet';
  $: completedSetsLabel = `${coachContext.completedSets ?? 0}/${coachContext.plannedSets ?? 0}`;

  afterUpdate(() => {
    const latest = coachMessages.at(-1);
    const signature = `${coachMessages.length}:${latest?.role ?? ''}:${latest?.content ?? ''}:${coachBusy}`;
    if (signature === lastMessageSignature) return;
    lastMessageSignature = signature;
    messagesElement?.scrollTo({ top: messagesElement.scrollHeight, behavior: 'smooth' });
  });

  function submitMessage(event) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || coachBusy || !modelLoaded) return;
    draft = '';
    dispatch('send', { message });
  }

  function handleComposerKeydown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitMessage(event);
    }
  }

  function handleWindowKeydown(event) {
    if (event.key === 'Escape') dispatch('close');
  }
</script>

<svelte:window on:keydown={handleWindowKeydown} />

<div class="modal-backdrop coach-backdrop" role="presentation" on:click={(event) => { if (event.target === event.currentTarget) dispatch('close'); }}>
  <dialog open class="coach-chat-modal" aria-modal="true" aria-labelledby="coach-chat-title">
    <header class="coach-chat-header">
      <div class="coach-chat-brand"><span class="model-icon">✳</span><div><p class="eyebrow">LOCAL TEXT COACH</p><h2 id="coach-chat-title">Session review</h2></div></div>
      <button class="modal-close" aria-label="Close coach chat" on:click={() => dispatch('close')}>×</button>
    </header>

    <section class="coach-session-summary" aria-label="Workout statistics sent to coach">
      <div class="coach-session-heading"><span class="eyebrow">REVIEW CONTEXT</span><strong>{coachContext.exerciseName || 'Workout'}</strong></div>
      <div class="coach-session-metrics">
        <span><strong>{coachContext.totalReps ?? 0}</strong> total reps</span>
        <span><strong>{completedSetsLabel}</strong> sets</span>
        <span><strong>{coachContext.elapsedLabel || '00:00'}</strong> elapsed</span>
        <span><strong>{coachContext.averagePace == null ? '—' : coachContext.averagePace}</strong> reps/min</span>
      </div>
      <p>Set {coachContext.currentSet ?? 1} of {coachContext.plannedSets ?? 0} · Target {coachContext.targetRepsPerSet ?? 0} reps per set · Reps by set: {setBreakdown}</p>
      {#if coachContext.exerciseId === 'curl'}
        <p>Current set arms: left {coachContext.leftArmReps ?? 0} · right {coachContext.rightArmReps ?? 0}</p>
      {/if}
    </section>

    <div bind:this={messagesElement} class="coach-messages" aria-live="polite" aria-label="Coach conversation">
      {#each coachMessages as message, index (`${index}-${message.role}`)}
        <article class:coach-message-user={message.role === 'user'} class:coach-message-assistant={message.role === 'assistant'} class="coach-message">
          <span>{message.role === 'user' ? 'YOU' : 'COACH'}</span>
          <p>{message.content}</p>
        </article>
      {/each}
      {#if coachBusy}
        <article class="coach-message coach-message-assistant coach-thinking" role="status"><span>COACH</span><p><i></i><i></i><i></i> Reviewing your session stats…</p></article>
      {/if}
      {#if !coachMessages.length && !modelLoaded}
        <div class="coach-welcome"><strong>Your workout review is ready to start.</strong><p>Load a local text model to review reps, sets, and elapsed time, then chat about the session. It receives these statistics only, not camera video.</p></div>
      {/if}
      {#if coachError}<p class="inline-error coach-chat-error" role="alert">{coachError}</p>{/if}
    </div>

    {#if modelLoaded}
      <form class="coach-composer" on:submit={submitMessage}>
        <label class="visually-hidden" for="coach-message">Message the workout coach</label>
        <textarea id="coach-message" bind:value={draft} rows="2" maxlength="600" placeholder="Ask about your reps, sets, pace, or next step…" disabled={coachBusy} on:keydown={handleComposerKeydown}></textarea>
        <button class="button primary coach-send-button" type="submit" aria-label="Send message" disabled={coachBusy || !draft.trim()}>{coachBusy ? 'Thinking…' : 'Send'} <span aria-hidden="true">↑</span></button>
      </form>
      <p class="coach-chat-privacy"><span class="status-dot"></span> Chat and workout stats stay on this device.</p>
    {:else}
      <button class="button primary wide coach-setup-button" on:click={() => dispatch('setupmodel')}>Set up local text model <span>→</span></button>
    {/if}
  </dialog>
</div>
