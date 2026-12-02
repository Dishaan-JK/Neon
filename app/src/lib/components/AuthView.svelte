<script>
  import { createEventDispatcher } from 'svelte';
  const dispatch = createEventDispatcher();
  export let authMode = 'login';
  export let hasAccount = false;
  export let authError = '';
  export let busy = false;
  let inputName = '';
  let pin = '';
  let pinError = '';

  function submit(event) {
    event.preventDefault();
    const normalizedPin = pin.trim();
    if (!/^[0-9]{4,12}$/.test(normalizedPin)) {
      pinError = 'Enter a PIN using 4 to 12 digits.';
      return;
    }
    pinError = '';
    dispatch('submit', { name: inputName.trim(), pin: normalizedPin });
  }
</script>

<main class="auth-screen">
  <div class="brand-lockup"><span class="brand-mark">N</span><span>NEON <i>FORM COACH</i></span></div>
  <section class="auth-content">
    <p class="eyebrow">YOUR TRAINING, ON YOUR DEVICE</p>
    <h1>{authMode === 'register' ? 'Create your profile' : 'Welcome back'}</h1>
    <p class="subtle auth-copy">A simple workout coach that keeps your camera and sessions in this browser.</p>
    <form on:submit={submit} class="auth-form">
      {#if authMode === 'register'}
        <label for="name">Name</label>
        <input id="name" bind:value={inputName} maxlength="32" autocomplete="name" placeholder="What should we call you?" required />
      {/if}
      <label for="pin">{authMode === 'register' ? 'Create a 4 to 12 digit PIN' : 'Your PIN'}</label>
      <input id="pin" bind:value={pin} type="password" inputmode="numeric" maxlength="12" autocomplete="current-password" placeholder="••••" aria-describedby="pin-hint" required />
      <small id="pin-hint" class="subtle pin-hint">PIN must contain 4 to 12 digits.</small>
      {#if pinError}<p class="inline-error" role="alert">{pinError}</p>{/if}
      {#if authError}<p class="inline-error" role="alert">{authError}</p>{/if}
      <button class="button primary wide" type="submit" disabled={busy}>{busy ? 'Opening your profile…' : authMode === 'register' ? 'Create profile' : 'Sign in'} <span>→</span></button>
    </form>
    {#if !hasAccount || authMode === 'register'}
      <button class="text-button auth-switch" on:click={() => dispatch('toggle')}>{authMode === 'register' ? 'I already have a profile' : 'Set up a local profile'}</button>
    {/if}
    <p class="privacy-note"><span class="status-dot"></span> No account or workout data leaves this browser.</p>
  </section>
  <div class="auth-foot">MOVE WELL. BUILD STEADILY.</div>
</main>
