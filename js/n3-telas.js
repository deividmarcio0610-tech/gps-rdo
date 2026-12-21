/*
 * Telas do N3 (pedido de 03/12/2026): lista do RDO aberto, registro, detalhe com a análise de
 * apoio e a aba Depois (tratamento). A lógica fica em js/n3.js; aqui só desenho e eventos.
 * Todo texto que veio de alguém passa por esc(): o relato pode ter qualquer coisa escrita.
 */
window.N3Telas = (() => {
  'use strict';

  const { icon, esc, fmtDate, toast, sheet, confirmar } = UI;

  let abertoId = null;   // N3 aberto no detalhe (null: lista)
  let escolhidas = null; // categorias marcadas antes de gerar a análise ({ id: Set })

  const mestre = () => Boolean(window.Conta?.ehMestre?.());
  const eu = (rdo) => {
    const u = window.Conta?.usuario?.();
    return { nome: u?.nome || rdo?.autor?.nome || rdo?.supervisor || '', email: u?.email || rdo?.autor?.email || '' };
  };
  const hojeIso = () => Store.todayIso();
  const dataHora = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.toLocaleDateString('pt-BR')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const COR_NIVEL = { Baixo: 'green', Médio: 'amber', Alto: 'red', Crítico: 'red' };
  const COR_STATUS = { aberto: 'amber', contido: 'amber', 'corrigido-pendente': 'amber', encaminhado: 'red', fechado: 'green', cancelado: '' };
  const seloStatus = (x) => `<span class="badge ${COR_STATUS[x.status] || ''}">${esc(N3.ROTULO_STATUS[x.status] || x.status)}</span>`;
  const seloNivel = (a) => (a ? `<span class="badge ${COR_NIVEL[a.nivel] || ''}">${esc(a.nivel)}</span>` : '');
  const origemNivel = (a) => (a.nivelOrigem === 'conferido'
    ? `conferido por pessoa autorizada${a.conferidoPor ? ` (${a.conferidoPor})` : ''}` : 'sugerido pelo app');

  /** Grava um N3 alterado dentro do RDO (troca pelo id). */
  function gravarItem(rdo, item) {
    const ok = Store.update(rdo.id, (d) => {
      const i = d.n3.findIndex((x) => x.id === item.id);
      if (i < 0) throw new Error('sumiu');
      d.n3[i] = item;
    });
    if (!ok) toast(Store.mensagemFalha());
    return ok;
  }

  // ---------------------------------------------------------------- foto do N3

  const doisDigitos = (n) => String(n).padStart(2, '0');
  /** Reduz, carimba e guarda a foto no N3. Devolve true só se ela ficou guardada. */
  async function anexarFoto(app, rdo, item, fase, arquivo, daCamera) {
    if (!arquivo) return false;
    toast('Anexando a foto...');
    const quando = daCamera || !arquivo.lastModified ? new Date() : new Date(arquivo.lastModified);
    const dataIso = `${quando.getFullYear()}-${doisDigitos(quando.getMonth() + 1)}-${doisDigitos(quando.getDate())}`;
    const hora = `${doisDigitos(quando.getHours())}:${doisDigitos(quando.getMinutes())}`;
    const carimbo = [
      `${fmtDate(dataIso)} ${hora} · RDO ${rdo.number}`,
      `N3 · foto ${fase === 'antes' ? 'antes' : 'depois'}`,
      [item.local, item.equipamento].filter(Boolean).join(' · '),
    ];
    let guardada;
    try {
      guardada = await Fotos.salvar(await Fotos.reduzir(arquivo, { carimbo }));
    } catch {
      toast('Não foi possível anexar a foto.');
      return false;
    }
    // no máximo uma foto por fase: a nova troca a anterior
    const velha = N3.fotoDe(Store.find(rdo.id), item.id, fase);
    const ok = Store.update(rdo.id, (d) => {
      d.photos = d.photos.filter((p) => !(p?.n3?.id === item.id && p.n3.fase === fase));
      d.photos.push({
        ...guardada, desc: `N3 ${fase}`, n3: { id: item.id, fase },
        timestamp: quando.toISOString(), date: dataIso, time: hora,
        latitude: null, longitude: null, origem: daCamera ? 'camera' : 'galeria',
      });
      const i = d.n3.findIndex((x) => x.id === item.id);
      if (i >= 0) d.n3[i] = { ...d.n3[i], atualizado: Math.max(Date.now(), (Number(d.n3[i].atualizado) || 0) + 1) };
    });
    if (!ok) { Fotos.remover([guardada]); toast(Store.mensagemFalha()); return false; }
    if (velha) Fotos.remover([velha]);
    toast('Foto anexada.');
    app.render();
    return true;
  }

  function blocoFoto(rdo, item, fase, pode) {
    const foto = N3.fotoDe(rdo, item.id, fase);
    const rotulo = fase === 'antes' ? 'Foto (antes)' : 'Foto (depois)';
    return `
      <div class="n3-foto">
        <div class="section-label">${rotulo}</div>
        ${foto ? `<figure class="photo"><img data-n3-foto="${esc(fase)}" alt="${esc(rotulo)}"></figure>` : '<div class="empty">Sem foto.</div>'}
        ${pode ? `
          <p class="aviso">${esc(N3.AVISO_FOTO)}</p>
          <div class="btn-row">
            <button class="btn ghost" data-foto-tirar="${esc(fase)}">${icon('camera', 16)}${foto ? 'Tirar outra' : 'Tirar foto'}</button>
            <button class="btn ghost" data-foto-galeria="${esc(fase)}">${icon('image', 16)}${foto ? 'Anexar outra' : 'Anexar foto'}</button>
          </div>
          <input type="file" accept="image/*" capture="environment" data-input-camera="${esc(fase)}" hidden>
          <input type="file" accept="image/*" data-input-galeria="${esc(fase)}" hidden>` : ''}
      </div>`;
  }

  function ligarFotos(root, app, rdo, item) {
    root.querySelectorAll('img[data-n3-foto]').forEach((img) => {
      const foto = N3.fotoDe(rdo, item.id, img.dataset.n3Foto);
      if (foto) Fotos.imagem(foto).then((src) => { if (src) img.src = src; });
    });
    for (const fase of ['antes', 'depois']) {
      const cam = root.querySelector(`[data-input-camera="${fase}"]`);
      const gal = root.querySelector(`[data-input-galeria="${fase}"]`);
      root.querySelector(`[data-foto-tirar="${fase}"]`)?.addEventListener('click', () => cam?.click());
      root.querySelector(`[data-foto-galeria="${fase}"]`)?.addEventListener('click', () => gal?.click());
      cam?.addEventListener('change', () => { const f = cam.files?.[0]; cam.value = ''; anexarFoto(app, rdo, item, fase, f, true); });
      gal?.addEventListener('change', () => { const f = gal.files?.[0]; gal.value = ''; anexarFoto(app, rdo, item, fase, f, false); });
    }
  }

  // ---------------------------------------------------------------- registrar

  async function registrar(app, rdo) {
    let valores = { descricao: '', grave: '', equipamento: '', local: rdo.location || '', foto: null };
    let r;
    // faltou algo: a folha volta com o que já foi escrito e com a foto escolhida
    for (;;) {
      valores = await sheet({
        title: 'Registrar N3',
        text: 'Condição insegura, quase-acidente ou risco que você viu. Data, hora e autor entram sozinhos.',
        fields: [
          { key: 'descricao', label: `O que você viu? (até ${N3.LIMITES.descricao} letras)`, type: 'textarea', placeholder: 'Descreva o que viu, onde e o que podia acontecer', value: valores.descricao },
          { key: 'grave', label: 'Houve lesão ou risco grave?', type: 'select', options: [{ value: '', label: 'Selecione' }, { value: 'nao', label: 'Não' }, { value: 'sim', label: 'Sim' }], value: valores.grave },
          { key: 'foto', label: 'Foto (opcional)', type: 'foto', aviso: N3.AVISO_FOTO, value: valores.foto },
          { key: 'equipamento', label: 'Equipamento (opcional)', placeholder: 'Qual equipamento', value: valores.equipamento },
          { key: 'local', label: 'Local (opcional)', placeholder: 'Onde', value: valores.local },
        ],
        submit: 'Salvar N3',
      });
      if (!valores) return;
      const { foto: _, ...relato } = valores;
      r = N3.novo({ ...relato, autor: eu(rdo) });
      if (r.ok) break;
      toast(r.erro);
    }
    if (!Store.update(rdo.id, (d) => { d.n3.push(r.item); })) { toast(Store.mensagemFalha()); return; }
    abertoId = r.item.id;
    escolhidas = null;
    // o relato já está salvo: se a foto falhar, o N3 fica e a foto entra depois pela tela dele
    const fotoEntrou = valores.foto ? await anexarFoto(app, rdo, r.item, 'antes', valores.foto.arquivo, valores.foto.daCamera) : true;
    if (r.item.grave === 'sim') {
      await sheet({ title: 'Atenção', text: N3.AVISO_GRAVE, submit: 'Entendi', danger: true });
    } else toast(fotoEntrou ? 'N3 salvo. Confirme os pontos de atenção e envie o PDF logo abaixo.' : 'N3 salvo sem a foto. Tente anexar de novo abaixo.');
    app.render();
  }

  // ---------------------------------------------------------------- relatório em PDF

  const ENVIAR = 'Enviar relatório N3 em PDF';
  const blocoRelatorio = (texto) => `
    <div class="section-label">Relatório N3</div>
    <p class="dica">${esc(texto)}</p>
    <button class="btn primary block" data-act="n3-enviar">${icon('output', 18)}<span>${ENVIAR}</span></button>
    <div class="btn-row">
      <button class="btn ghost" data-act="n3-abrir">${icon('output', 16)}Abrir</button>
      <button class="btn ghost" data-act="n3-baixar">${icon('download', 16)}Baixar</button>
    </div>`;

  /** Tratamento digitado e não salvo: avisa, porque não sairia no PDF e se perderia ao redesenhar. */
  function tratamentoSolto(root) {
    const solto = [...root.querySelectorAll('[data-dep]')].some((c) => (c.tagName === 'SELECT'
      ? [...c.options].some((o) => o.selected !== o.defaultSelected) : c.value !== c.defaultValue));
    if (solto) toast('Há tratamento não salvo. Toque em Salvar tratamento primeiro.');
    return solto;
  }

  /** Botões do relatório. `n3Id` vazio: todos os N3 do RDO. O RDO é lido na hora do toque. */
  function ligarRelatorio(root, rdo, n3Id) {
    const enviar = root.querySelector('[data-act="n3-enviar"]');
    if (!enviar) return;
    const opcoes = { formato: 'n3', n3Id };
    const atual = () => Store.find(rdo.id) || rdo;
    const nativo = () => window.Capacitor?.isNativePlatform?.() === true;
    const ocupado = (botao, fazer) => async () => {
      if (tratamentoSolto(root)) return;
      botao.disabled = true;
      try { await fazer(); } catch { toast('Não foi possível gerar o relatório N3.'); } finally { botao.disabled = false; }
    };

    const abrir = root.querySelector('[data-act="n3-abrir"]');
    abrir.addEventListener('click', ocupado(abrir, async () => {
      // a aba abre já no toque: depois do await o navegador bloqueia
      const janela = nativo() ? null : window.open('', '_blank');
      let r = '';
      try { r = await Pdf.abrir(atual(), janela, opcoes); } finally { if (janela && r !== 'aberto') janela.close(); }
      if (r === 'baixado') toast('O navegador bloqueou a aba nova: o PDF foi baixado.');
    }));

    const baixar = root.querySelector('[data-act="n3-baixar"]');
    baixar.addEventListener('click', ocupado(baixar, async () => {
      if (await Pdf.gerar(atual(), opcoes) !== 'cancelado') toast('Relatório N3 gerado.');
    }));

    // 1º toque monta, 2º envia: o Safari só abre o compartilhar dentro de um toque
    const rotulo = enviar.querySelector('span');
    const legenda = `Relatório N3 · Segurança — RDO ${rdo.number} - ${fmtDate(rdo.date)}`;
    const depois = (r) => {
      if (r === 'compartilhado') toast('PDF enviado para o compartilhar.');
      if (r === 'baixado') toast('Este navegador não compartilha arquivo: o PDF foi baixado para você anexar.');
    };
    let pronto = null;
    enviar.addEventListener('click', ocupado(enviar, async () => {
      if (pronto) {
        const p = pronto;
        pronto = null;
        rotulo.textContent = ENVIAR;
        depois(await p.enviar(legenda));
        return;
      }
      rotulo.textContent = 'Montando o PDF...';
      try {
        const p = await Pdf.preparar(atual(), opcoes);
        if (nativo()) depois(await p.enviar(legenda)); else pronto = p;
      } finally { rotulo.textContent = pronto ? 'PDF pronto: toque para enviar' : ENVIAR; }
    }));
  }

  // ---------------------------------------------------------------- lista

  function lista(app, rdo) {
    const itens = N3.ativos(rdo).slice().reverse();
    const hoje = hojeIso();
    return {
      titulo: 'N3 · Segurança',
      html: `
        <div class="rdo-aberto">RDO aberto: <strong>${esc(rdo.number)}</strong> · ${fmtDate(rdo.date)}</div>
        <button class="btn danger block" data-act="n3-novo">${icon('plus', 16)}Registrar N3</button>
        <p class="dica">Condição insegura, quase-acidente ou risco. Em risco grave, pare e avise o supervisor e a segurança antes de registrar.</p>
        ${itens.length === 0 ? '<div class="empty-state">Nenhum N3 neste RDO.</div>' : itens.map((x) => `
          <div class="card">
            <button class="body editar" data-n3="${esc(x.id)}">
              <div class="name">${esc(x.descricao.length > 90 ? `${x.descricao.slice(0, 90)}…` : x.descricao)}</div>
              <div class="sub">${esc([dataHora(x.criadoEm), x.autor.nome, x.local].filter(Boolean).join(' · '))}${N3.vencido(x, hoje) ? ' · <strong class="txt-red">vencido</strong>' : ''}</div>
              <div class="n3-selos">${seloNivel(x.analise)}${seloStatus(x)}</div>
            </button>
          </div>`).join('')}
        ${itens.length ? blocoRelatorio(`PDF no padrão do RDO, uma folha por N3: pontos de atenção, medidas de controle, tratamento e fotos.${itens.some((x) => !x.analise) ? ' Há N3 com pontos de atenção ainda não confirmados: abra e confirme antes de enviar.' : ''}`) : ''}`,
      bind(root) {
        ligarRelatorio(root, rdo, '');
        root.querySelector('[data-act="n3-novo"]').addEventListener('click', () => registrar(app, rdo));
        root.querySelectorAll('[data-n3]').forEach((b) => b.addEventListener('click', () => {
          abertoId = b.dataset.n3;
          escolhidas = null;
          app.render();
        }));
      },
    };
  }

  // ---------------------------------------------------------------- detalhe

  function blocoAnalise(item, pode) {
    const cats = new Map(N3Base.categorias.map((c) => [c.id, c]));
    const a = item.analise;
    if (a && !escolhidas) {
      // as mesmas do relatório em PDF, sem corte
      const { pontos, primeira, medidas } = N3Motor.pontosEMedidas(item);
      return `
        <div class="section-label">Pontos de atenção e medidas de controle</div>
        <div class="card n3-analise"><div class="body">
          <div class="name">Nível: ${seloNivel(a)} <small>${esc(origemNivel(a))} · ${a.pontos} de 25</small></div>
          <div class="sub"><strong>Pontos de atenção:</strong> ${esc(pontos.map((p) => p.nome).join('; ') || 'nenhum confirmado')}</div>
          <div class="sub"><strong>Medidas de controle</strong></div>
          ${primeira ? `<div class="sub txt-red"><strong>Primeiro: ${esc(primeira)}.</strong></div>` : ''}
          ${medidas.map((m) => `<div class="sub"><strong>${esc(m.tipo)}:</strong> ${m.textos.map(esc).join(' · ')}</div>`).join('')}
          <p class="dica">${esc(a.aviso)}</p>
        </div></div>
        <div class="btn-row">
          ${pode ? '<button class="btn ghost" data-act="medida">Acrescentar medida</button><button class="btn ghost" data-act="refazer">Mudar pontos</button>' : ''}
          ${mestre() ? '<button class="btn ghost" data-act="conferir">Conferir nível</button>' : ''}
        </div>`;
    }
    if (!pode) return '<div class="section-label">Pontos de atenção e medidas de controle</div><div class="empty">Nenhum ponto confirmado.</div>';
    const sug = N3Motor.sugerir({ descricao: item.descricao, contexto: { equipamento: item.equipamento, local: item.local } });
    const marcadas = escolhidas?.ids || new Set();
    const caixa = (c, nota) => `<label class="check"><input type="checkbox" data-cat="${esc(c.id)}"${marcadas.has(c.id) ? ' checked' : ''}><span>${esc(c.nome)}</span>${nota ? `<small>${esc(nota)}</small>` : ''}</label>`;
    const sugeridas = sug.sugestoes.map((s) => cats.get(s.id));
    const resto = N3Base.categorias.filter((c) => !sug.sugestoes.some((s) => s.id === c.id));
    return `
      <div class="section-label">Pontos de atenção e medidas de controle</div>
      <p class="dica">O app sugere os pontos de atenção pelo texto. Marque só os que valem; as medidas de controle entram em seguida.</p>
      ${sug.nadaReconhecido ? '<div class="aviso">Nada reconhecido no texto. Isso não quer dizer que não há risco: escolha na lista abaixo ou marque Outro risco / Não sei.</div>' : ''}
      <div class="checks">${sugeridas.map((c) => caixa(c, 'sugerido')).join('')}</div>
      <details class="n3-todas"${sug.nadaReconhecido ? ' open' : ''}><summary>Todos os pontos de atenção</summary>
        <div class="checks">${resto.map((c) => caixa(c, c.nr)).join('')}</div></details>
      <button class="btn primary block" data-act="analisar">Confirmar pontos e ver medidas</button>`;
  }

  function opcoesStatus(item) {
    const todos = N3.STATUS;
    const permitidos = mestre() ? todos
      : (['aberto', 'contido'].includes(item.status) ? [item.status, ...['contido', 'corrigido-pendente'].filter((s) => s !== item.status)] : [item.status]);
    return permitidos.map((s) => `<option value="${esc(s)}"${s === item.status ? ' selected' : ''}>${esc(N3.ROTULO_STATUS[s])}</option>`).join('');
  }

  function blocoDepois(item, pode) {
    const d = item.depois;
    const enc = N3.encerrado(item);
    const editavel = pode && (!enc || mestre());
    const campo = (k, rotulo, tipo = 'text', extra = '') => `<div class="field"><label for="n3-${k}">${esc(rotulo)}</label>
      <input id="n3-${k}" data-dep="${k}" type="${tipo}" value="${esc(d[k] || '')}"${editavel ? '' : ' readonly'}${extra}></div>`;
    return `
      <div class="section-label">Depois (tratamento)</div>
      <div class="field"><label for="n3-status">Situação</label>
        <select id="n3-status" data-dep="status"${editavel ? '' : ' disabled'}>${opcoesStatus(item)}</select></div>
      <div class="field"><label for="n3-acao">Ação feita ou a fazer</label>
        <textarea id="n3-acao" data-dep="acao" maxlength="${N3.LIMITES.acao}"${editavel ? '' : ' readonly'}>${esc(d.acao)}</textarea></div>
      <div class="form-grid">
        ${campo('responsavel', 'Responsável', 'text', ` maxlength="${N3.LIMITES.curto}"`)}
        ${campo('prazo', 'Prazo', 'date')}
        ${campo('executor', 'Quem executou', 'text', ` maxlength="${N3.LIMITES.curto}"`)}
      </div>
      ${d.em ? `<p class="dica">Última ação registrada em ${esc(dataHora(d.em))}.</p>` : ''}
      ${editavel ? `
        <div class="field"><label for="n3-nota">Nota (obrigatória para reabrir ou cancelar)</label>
          <input id="n3-nota" type="text" data-dep="nota" maxlength="${N3.LIMITES.nota}"></div>
        <button class="btn primary block" data-act="salvar-depois">Salvar tratamento</button>
        ${mestre() ? '' : '<p class="dica">Corrigido na hora fica aguardando a conferência da conta principal, que fecha o N3.</p>'}` : ''}
      <div class="section-label">Histórico</div>
      <div class="n3-hist">${d.historico.slice().reverse().map((h) => `
        <div class="sub">${esc(dataHora(h.em))} · ${esc(h.por)} · ${esc(h.de && h.de !== h.para ? `${N3.ROTULO_STATUS[h.de]} → ` : '')}${esc(N3.ROTULO_STATUS[h.para] || '')}${h.nota ? ` · ${esc(h.nota)}` : ''}</div>`).join('') || '<div class="empty">Sem histórico.</div>'}</div>`;
  }

  // Áudio do Tiago de 18/12/2026, "o N3 não tem botão de enviar": o Enviar ficava no fim da
  // página, depois do tratamento e do histórico. Agora vem logo após os pontos de atenção.
  function detalhe(app, rdo, item) {
    const pode = !N3.encerrado(item) || mestre();
    return {
      titulo: 'N3 · Segurança',
      html: `
        <button class="btn ghost" data-act="voltar">‹ Voltar à lista do N3</button>
        ${item.grave === 'sim' ? `<div class="aviso erro">${esc(N3.AVISO_GRAVE)}</div>` : ''}
        <div class="section-label">Relato · ${esc(dataHora(item.criadoEm))}</div>
        <div class="card"><div class="body">
          <div class="name n3-relato">${esc(item.descricao)}</div>
          <div class="sub">Lesão ou risco grave: <strong>${item.grave === 'sim' ? 'Sim' : 'Não'}</strong></div>
          ${item.equipamento ? `<div class="sub">Equipamento: ${esc(item.equipamento)}</div>` : ''}
          ${item.local ? `<div class="sub">Local: ${esc(item.local)}</div>` : ''}
          <div class="sub">Autor: ${esc(item.autor.nome)} · RDO ${esc(rdo.number)}</div>
        </div>${seloStatus(item)}</div>
        <p class="dica">O relato não muda depois de salvo. O que muda é a análise e o tratamento, com histórico.</p>
        ${blocoFoto(rdo, item, 'antes', pode && !N3.encerrado(item))}
        ${blocoAnalise(item, pode && !N3.encerrado(item))}
        ${blocoRelatorio(item.analise ? 'PDF só deste N3, no padrão do RDO. Depois do tratamento, envie de novo: o PDF sai com o que estiver salvo.' : 'PDF só deste N3. Confirme os pontos de atenção acima: sem isso eles saem como sugestão não confirmada.')}
        ${blocoDepois(item, pode)}
        ${blocoFoto(rdo, item, 'depois', pode)}
        ${mestre() ? `<button class="btn ghost block" data-act="apagar-n3">${icon('trash', 16)}Apagar este N3</button>` : ''}`,
      bind(root) {
        root.querySelector('[data-act="voltar"]').addEventListener('click', () => { abertoId = null; escolhidas = null; app.render(); });
        ligarFotos(root, app, rdo, item);
        ligarRelatorio(root, rdo, item.id);

        root.querySelectorAll('[data-cat]').forEach((c) => c.addEventListener('change', () => {
          escolhidas = escolhidas || { ids: new Set() };
          if (c.checked) escolhidas.ids.add(c.dataset.cat); else escolhidas.ids.delete(c.dataset.cat);
        }));
        root.querySelector('[data-act="refazer"]')?.addEventListener('click', () => {
          escolhidas = { ids: new Set(item.analise?.confirmadas || []) };
          app.render();
        });
        root.querySelector('[data-act="analisar"]')?.addEventListener('click', () => {
          const confirmadas = [...(escolhidas?.ids || [])];
          if (!confirmadas.length) { toast('Marque ao menos um ponto de atenção (ou Outro risco / Não sei).'); return; }
          let analise = N3Motor.analisar({ descricao: item.descricao, grave: item.grave, confirmadas, contexto: { equipamento: item.equipamento, local: item.local } });
          // as medidas escritas à mão continuam; a que não couber é avisada
          let fora = 0;
          N3Motor.medidasEscritas(item.analise).forEach((m) => {
            const com = N3Motor.comMedida(analise, m);
            if (com.ok) analise = com.analise; else fora += 1;
          });
          const r = N3.comAnalise(item, analise);
          if (!r.ok) { toast(r.erro); return; }
          if (!gravarItem(rdo, r.item)) return;
          escolhidas = null;
          toast(fora ? `Pontos salvos. ${fora} medida(s) escrita(s) à mão não coube(ram) na lista.` : 'Pontos de atenção e medidas salvos.');
          app.render();
        });
        root.querySelector('[data-act="medida"]')?.addEventListener('click', async () => {
          if (tratamentoSolto(root)) return;
          const v = await sheet({
            title: 'Acrescentar medida de controle',
            fields: [
              { key: 'texto', label: 'Medida (até 300 letras)', type: 'textarea', placeholder: 'O que controla esse risco' },
              { key: 'tipo', label: 'Tipo', type: 'select', value: 'administrativa', options: N3Motor.HIERARQUIA.map((t) => ({ value: t, label: N3Motor.ROTULO_HIERARQUIA[t] })) },
            ],
            submit: 'Salvar medida',
          });
          if (!v) return;
          const com = N3Motor.comMedida(item.analise, v);
          if (!com.ok) { toast(com.erro); return; }
          const r = N3.comAnalise(item, com.analise);
          if (!r.ok) { toast(r.erro); return; }
          if (gravarItem(rdo, r.item)) { toast('Medida salva.'); app.render(); }
        });
        root.querySelector('[data-act="conferir"]')?.addEventListener('click', async () => {
          const opc = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }));
          const v = await sheet({
            title: 'Conferir nível',
            text: 'Severidade × probabilidade (1 a 5 cada). Fica como "conferido por pessoa autorizada".',
            fields: [
              { key: 'sev', label: 'Severidade', type: 'select', options: opc, value: String(item.analise.severidade) },
              { key: 'prob', label: 'Probabilidade', type: 'select', options: opc, value: String(item.analise.probabilidade) },
            ],
            submit: 'Salvar nível',
          });
          if (!v) return;
          const r = N3.comAnalise(item, N3Motor.conferir(item.analise, Number(v.sev), Number(v.prob), eu(rdo).nome));
          if (!r.ok) { toast(r.erro); return; }
          if (gravarItem(rdo, r.item)) { toast('Nível conferido.'); app.render(); }
        });
        root.querySelector('[data-act="salvar-depois"]')?.addEventListener('click', () => {
          const val = (k) => root.querySelector(`[data-dep="${k}"]`)?.value ?? '';
          const r = N3.tratar(item, {
            status: val('status'), acao: val('acao'), responsavel: val('responsavel'), prazo: val('prazo'), executor: val('executor'),
          }, { nome: eu(rdo).nome, mestre: mestre(), nota: val('nota') });
          if (!r.ok) { toast(r.erro); return; }
          if (gravarItem(rdo, r.item)) { toast('Tratamento salvo.'); app.render(); }
        });
        root.querySelector('[data-act="apagar-n3"]')?.addEventListener('click', async () => {
          if (!await confirmar('Apagar N3', 'O N3 sai das listas e dos relatórios. O registro fica guardado no RDO.', 'Apagar')) return;
          const r = N3.apagar(item, { nome: eu(rdo).nome, mestre: mestre() });
          if (!r.ok) { toast(r.erro); return; }
          if (gravarItem(rdo, r.item)) { abertoId = null; toast('N3 apagado.'); app.render(); }
        });
      },
    };
  }

  /** Sem RDO aberto: não cria RDO escondido; pede para abrir ou criar. */
  function semRdo(app) {
    return {
      titulo: 'N3 · Segurança',
      html: `
        <div class="aviso">O N3 fica dentro de um RDO. Abra ou crie o RDO do dia primeiro.</div>
        <button class="btn primary block" data-act="abrir-rdo">${icon('file', 16)}Abrir ou criar RDO</button>`,
      bind(root) { root.querySelector('[data-act="abrir-rdo"]').addEventListener('click', () => app.go('report')); },
    };
  }

  function tela(app, rdo) {
    if (!rdo) return semRdo(app);
    const item = abertoId ? N3.ativos(rdo).find((x) => x.id === abertoId) : null;
    if (abertoId && !item) abertoId = null;
    return item ? detalhe(app, rdo, item) : lista(app, rdo);
  }

  function aoEntrar() { abertoId = null; escolhidas = null; }

  /** Voltar do aparelho com um N3 aberto: volta para a lista do N3. Devolve true se voltou. */
  function voltar() {
    if (!abertoId) return false;
    abertoId = null;
    escolhidas = null;
    return true;
  }

  return { tela, aoEntrar, voltar };
})();
