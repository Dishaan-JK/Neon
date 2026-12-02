<script>
  import { onMount } from 'svelte';
  import { startPoseMonitor } from '../monitor.js';

  export let exerciseId;
  export let cameraError = '';
  export let monitorStatus = 'Starting camera';
  export let onState = () => {};
  export let onStatus = () => {};
  export let onError = () => {};
  let videoElement;
  let canvasElement;
  let controller;
  let disposed = false;
  let cancellation;

  onMount(() => {
    cancellation = new AbortController();
    onStatus('Requesting camera access');
    startPoseMonitor(videoElement, canvasElement, exerciseId, onState, onStatus, cancellation.signal).then((value) => {
      if (disposed) value.stop();
      else controller = value;
    }).catch((error) => {
      if (!disposed) onError(error.message || 'Camera could not start. Check permission and try again.');
    });
    return () => {
      disposed = true;
      cancellation.abort();
      controller?.stop();
    };
  });
</script>

<section class="camera-stage" aria-label="Live camera monitoring">
  <video bind:this={videoElement} class="camera-video" autoplay muted playsinline></video>
  <canvas bind:this={canvasElement} class="pose-canvas"></canvas>
  {#if !controller}<div class="camera-placeholder"><span class="camera-ring">✳</span><strong>{cameraError ? 'Camera not ready' : monitorStatus}</strong><small>{cameraError || 'Allow camera access to start live pose monitoring.'}</small></div>{/if}
  <div class="camera-badge"><span class="status-dot"></span>{monitorStatus}</div>
</section>
