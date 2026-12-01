/* V74.54 - Leitor unificado em tela cheia, para PITSTOP e Prevenção/Avaria. */
(() => {
  let stream = null, timer = null, overlay = null, session = 0, recognizing = false;
  let onFound = null;
  function close() {
    session++;
    if (timer !== null) { clearTimeout(timer); timer = null; }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (overlay) { overlay.remove(); overlay = null; }
    document.body.classList.remove('mb-camera-open');
    recognizing = false;
    onFound = null;
  }
  async function open(options = {}) {
    close();
    if (!('BarcodeDetector' in window)) throw Error('Leitura automática não disponível neste navegador. Utilize o leitor físico ou digite o código.');
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Acesso à câmera indisponível neste dispositivo ou conexão.');
    const thisSession = session;
    onFound = options.onDetected;
    overlay = document.createElement('div');
    overlay.className = 'mb-camera-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Leitura de código de barras');
    overlay.innerHTML = `<div class="mb-camera-head"><strong>Escanear código de barras</strong><button type="button" class="mb-camera-close" aria-label="Fechar câmera">✕</button></div>
      <div class="mb-camera-stage"><video autoplay playsinline muted aria-label="Imagem da câmera traseira"></video><div class="mb-camera-target" aria-hidden="true"><span></span></div></div>
      <div class="mb-camera-footer"><p>Aproxime o código da área central e mantenha o celular firme.</p><button type="button" class="mb-camera-end">Fechar leitor</button></div>`;
    document.body.appendChild(overlay);
    document.body.classList.add('mb-camera-open');
    overlay.querySelector('.mb-camera-close').onclick = close;
    overlay.querySelector('.mb-camera-end').onclick = close;
    overlay.querySelector('.mb-camera-close').focus();
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:false, video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      if (thisSession !== session) { stream.getTracks().forEach(t=>t.stop()); stream=null; return; }
      const video = overlay.querySelector('video');
      video.srcObject = stream;
      await video.play();
      const detector = new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e','code_128','code_39']});
      const read = async () => {
        if (thisSession !== session || !stream || recognizing) return;
        try {
          const codes = await detector.detect(video);
          if (thisSession !== session) return;
          const value = codes.find(c => c.rawValue)?.rawValue?.trim();
          if (value) {
            recognizing = true;
            const callback = onFound;
            close();
            if (typeof callback === 'function') await callback(value);
            return;
          }
        } catch (_) { /* frames not yet ready, continue */ }
        if (thisSession === session && stream) timer = setTimeout(read, 220);
      };
      read();
    } catch(err) { close(); throw err; }
  }
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && overlay) {event.preventDefault();close();} });
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  window.addEventListener('pagehide', close);
  window.addEventListener('popstate', close);
  window.addEventListener('hashchange', close);
  window.ManairaBarcodeCamera = {open, close, get isOpen(){return !!overlay;}};
})();
