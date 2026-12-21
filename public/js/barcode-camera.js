/* V74.111 - Leitor unificado em tela cheia, utilizado também pela Consulta de Produtos. */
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
    if (!window.isSecureContext) throw Error('A câmera requer HTTPS. Abra o Manaíra Board pelo endereço seguro.');
    if (!navigator.mediaDevices?.getUserMedia) throw Error('Acesso à câmera indisponível neste dispositivo. Utilize o leitor físico ou digite o código.');
    if (typeof window.BarcodeDetector !== 'function') throw Error('Leitura automática não disponível neste navegador. Use um navegador compatível (como Chrome no Android), o leitor físico ou digite o código.');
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
      const formatos = ['ean_13','ean_8','upc_a','upc_e','code_128','code_39'];
      const suportados = typeof window.BarcodeDetector.getSupportedFormats === 'function'
        ? await window.BarcodeDetector.getSupportedFormats() : formatos;
      if (thisSession !== session) return;
      const formatosAtivos = formatos.filter(f => suportados.includes(f));
      if (!formatosAtivos.length) throw Error('O navegador não reconhece os formatos de código de barras de produtos.');
      const detector = new window.BarcodeDetector({formats:formatosAtivos});
      // Uma permissão atrasada pertence à sessão que a solicitou, nunca à próxima.
      const media = await navigator.mediaDevices.getUserMedia({audio:false, video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
      if (thisSession !== session) { media.getTracks().forEach(t=>t.stop()); return; }
      stream = media;
      const video = overlay.querySelector('video');
      video.srcObject = media;
      await video.play();
      if (thisSession !== session) return;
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
    } catch(err) { if (thisSession !== session) return; close(); throw err; }
  }
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && overlay) {event.preventDefault();close();} });
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  window.addEventListener('pagehide', close);
  window.addEventListener('popstate', close);
  window.addEventListener('hashchange', close);
  window.ManairaBarcodeCamera = {open, close, get isOpen(){return !!overlay;}};
})();
