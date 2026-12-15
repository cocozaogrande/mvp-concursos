(() => {
  const c = window.SITE_CONTENT || {};
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const setText = (selector, value) => $$(selector).forEach(el => { el.textContent = value; });
  const formatDate = iso => {
    if (!iso) return '';
    const [year, month, day] = iso.split('-').map(Number);
    return new Intl.DateTimeFormat('pt-BR', {day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(year, month - 1, day));
  };
  const today = new Date();
  const endOfDay = iso => {
    const [y,m,d] = iso.split('-').map(Number);
    return new Date(y,m-1,d,23,59,59);
  };

  setText('[data-brand]', c.brand || 'Resumix');
  setText('[data-compare-brand]', c.brand || 'Resumix');
  $('.sheet-brand').textContent = (c.brand || 'Resumix').toUpperCase();
  $('.site-header .brand').setAttribute('aria-label', `${c.brand || 'Resumix'}, início`);
  setText('[data-original-price]', c.precoOriginal || 'R$ 79,00');
  setText('[data-current-price]', c.precoAtual || 'R$ 19,90');
  $('#current-year').textContent = String(today.getFullYear());
  if (c.edital && c.cargo) {
    document.title = `${c.cargo} | ${c.orgao} — ${c.brand}`;
    $('meta[name="description"]').content = `Material digital para ${c.cargo} da ${c.orgao}. Resumos e questões comentadas para estudar com direção.`;
    const siglaCargo = `${c.siglaCurta || c.edital} / ${c.cargo}`.toUpperCase();
    $('.hero-eyebrow').innerHTML = `<span class="live-dot"></span> ${siglaCargo}`;
    const dataProvaFmt = c.dataProva ? formatDate(c.dataProva) : '';
    const date = dataProvaFmt ? ` · Prova ${dataProvaFmt}` : '';
    setText('[data-edital-label]', `${c.edital} · ${c.cargo}${date}`);
    $('.hero-description').textContent = `Para quem vai prestar ${c.cargo} da ${c.orgao}: transforme um edital extenso em estudo com direção, resumos objetivos e questões comentadas.`;
    $('[data-audience]').textContent = `Para candidatos a ${c.cargo} da ${c.orgao}, de nível ${c.nivel || 'a confirmar'}. A prova informada está marcada para ${formatDate(c.dataProva)}. Material independente, sem vínculo com o órgão ou a banca.`;
    $('.trust-copy>p').textContent = `Para quem se inscreveu no concurso da PC-PE e quer aproveitar o tempo até a prova. Seja você iniciante ou já esteja estudando, não perca horas com material genérico.`;
    $('.offer-copy>p').textContent = `Prepare-se para a prova de ${formatDate(c.dataProva)} com resumos objetivos e questões comentadas, em um material digital pensado para Agente e Escrivão da PC-PE.`;
    const timing = c.prazoInscricao && today <= endOfDay(c.prazoInscricao)
      ? `Inscrições até ${formatDate(c.prazoInscricao)}. Prova em ${formatDate(c.dataProva)}.`
      : `Prova em ${formatDate(c.dataProva)}. Comece sua preparação agora.`;
    $('.hero-foot').innerHTML = `<span class="mini-check" aria-hidden="true">✓</span> ${timing} <span class="hero-foot-divider"></span><span class="mini-check" aria-hidden="true">✓</span> Garantia de 7 dias`;
    $('.sheet-kicker').textContent = siglaCargo;
    $('.sheet-main p').textContent = `Preparação para a prova${dataProvaFmt ? ` de ${dataProvaFmt}` : ''}. Resumos objetivos e questões comentadas.`;
  }

  const details = [];
  if (c.edital) details.push(c.edital);
  if (c.banca) details.push(`Banca: ${c.banca}`);
  if (c.nivel) details.push(`Nível ${c.nivel}`);
  const disciplinasDefinidas = Array.isArray(c.disciplinas) && c.disciplinas.length > 0;
  if (details.length) {
    const aviso = disciplinasDefinidas ? '.' : '. A lista de disciplinas e as quantidades do material serão publicadas quando confirmadas.';
    $('[data-details-intro]').textContent = details.join(' · ') + aviso;
  }
  if (disciplinasDefinidas) {
    const list = $('[data-disciplines]');
    c.disciplinas.forEach(subject => { const item = document.createElement('span'); item.textContent = subject; list.append(item); });
  }
  if (Array.isArray(c.bonus) && c.bonus.length) {
    const bonus = $('[data-bonus]'); bonus.hidden = false; bonus.textContent = `Bônus inclusos: ${c.bonus.join(', ')}.`;
  }
  const setCount = (selector, wrapSelector, value) => {
    const el = $(selector), wrap = $(wrapSelector);
    if (Number.isFinite(value) && value > 0) {
      el.dataset.count = String(value); el.textContent = '0';
    } else { el.textContent = '—'; wrap.classList.add('pending'); wrap.title = 'Quantidade a confirmar'; }
  };
  setCount('[data-pages]','[data-pages-wrap]',c.paginas);
  setCount('[data-subjects]','[data-subjects-wrap]',c.disciplinas?.length);
  setCount('[data-questions]','[data-questions-wrap]',c.questoes);
  if (c.autorNome) {
    $('[data-creator] strong').textContent = c.autorNome;
    $('[data-creator] span').textContent = c.autorDescricao || 'Responsável por este material.';
  }

  const notice = $('#site-notice');
  let noticeTimer;
  const showNotice = message => {
    notice.textContent = message; notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 5500);
  };
  $$('.purchase-link').forEach(link => {
    if (c.checkoutUrl) { link.href = c.checkoutUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; }
    else link.addEventListener('click', event => { event.preventDefault(); showNotice('O link de compra ainda está sendo configurado. Volte em breve para adquirir o material.'); });
  });
  // Sem URL real de login/cadastro, esconde os links em vez de apontar para rotas inexistentes.
  $$('[data-login]').forEach(link => { if (c.loginUrl) link.href = c.loginUrl; else link.hidden = true; });
  $$('[data-signup]').forEach(link => { if (c.cadastroUrl) link.href = c.cadastroUrl; else link.hidden = true; });
  if (c.politicaPrivacidadeUrl) $('[data-privacy]').href = c.politicaPrivacidadeUrl;
  if (c.termosUrl) $('[data-terms]').href = c.termosUrl;
  if (c.contatoEmail) $('[data-contact]').href = `mailto:${c.contatoEmail}`;
  else $('[data-contact]').addEventListener('click', event => { event.preventDefault(); showNotice('O canal de contato será informado em breve.'); });
  $$('[data-privacy], [data-terms]').forEach(link => {
    if (link.getAttribute('href') === '#duvidas') link.addEventListener('click', e => { e.preventDefault(); showNotice('Este documento será publicado antes da abertura das vendas.'); });
  });

  const menuToggle = $('.menu-toggle'), menu = $('#mobile-menu');
  const closeMenu = () => { menu.hidden = true; menuToggle.setAttribute('aria-expanded','false'); menuToggle.setAttribute('aria-label','Abrir menu'); document.body.classList.remove('menu-open'); };
  menuToggle.addEventListener('click', () => {
    const open = menuToggle.getAttribute('aria-expanded') !== 'true';
    menu.hidden = !open; menuToggle.setAttribute('aria-expanded',String(open)); menuToggle.setAttribute('aria-label',open?'Fechar menu':'Abrir menu'); document.body.classList.toggle('menu-open',open);
  });
  $$('#mobile-menu a').forEach(link => link.addEventListener('click',closeMenu));
  document.addEventListener('keydown',e => { if(e.key === 'Escape') closeMenu(); });

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const title = $('.hero-title');
  if (!reduceMotion) {
    let index = 0;
    title.querySelectorAll('span').forEach(line => {
      const words = line.innerHTML.match(/<em>.*?<\/em>|[^\s]+/g) || [];
      line.innerHTML = words.map(word => `<span class="word" style="--i:${index++}">${word}</span>`).join(' ');
    });
  }
  const progress = $('.scroll-progress');
  let ticking = false;
  const updateProgress = () => { progress.style.width = `${Math.min(100,Math.max(0,window.scrollY / (document.documentElement.scrollHeight - innerHeight) * 100))}%`; ticking = false; };
  addEventListener('scroll', () => { if (!ticking) { requestAnimationFrame(updateProgress); ticking = true; } }, {passive:true});
  updateProgress();
  if (!reduceMotion && 'IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add('in-view'); revealObserver.unobserve(entry.target); } }), {threshold:.08,rootMargin:'0px 0px -35px 0px'});
    $$('.reveal').forEach(el => revealObserver.observe(el));
    const counterObserver = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target, target = Number(el.dataset.count), start = performance.now();
      const frame = time => { const p = Math.min(1,(time-start)/950); el.textContent = Math.round(target*(1-Math.pow(1-p,3))).toLocaleString('pt-BR') + (el.dataset.suffix || ''); if(p<1) requestAnimationFrame(frame); };
      requestAnimationFrame(frame); counterObserver.unobserve(el);
    }),{threshold:.5});
    $$('[data-count]').forEach(el => counterObserver.observe(el));
  } else {
    $$('.reveal').forEach(el => el.classList.add('in-view'));
    $$('[data-count]').forEach(el => {el.textContent=Number(el.dataset.count).toLocaleString('pt-BR') + (el.dataset.suffix || '')});
  }

  const answers = {
    direto:'Tente responder sem consultar o resumo. Depois, leia o comentário para entender o motivo da alternativa correta e anote o ponto que errou.',
    detalhado:'1. Leia o enunciado e marque sua resposta sem olhar o resumo. 2. Confira o comentário da questão. 3. Identifique por que a alternativa correta funciona e por que as outras não. 4. Anote o tema que precisa revisar.'
  };
  const bubble = $('#answer-bubble');
  $$('.tone-button').forEach(button => button.addEventListener('click', () => {
    if(button.classList.contains('is-active')) return;
    $$('.tone-button').forEach(el => {el.classList.toggle('is-active',el===button);el.setAttribute('aria-pressed',String(el===button));});
    if(reduceMotion) bubble.textContent = answers[button.dataset.tone];
    else { bubble.classList.add('changing'); setTimeout(() => {bubble.textContent=answers[button.dataset.tone];bubble.classList.remove('changing');},190); }
  }));
})();
