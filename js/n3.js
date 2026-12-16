/*
 * N3 (pedido de 03/12/2026): registro de condição insegura, quase-acidente ou risco de
 * segurança dentro do RDO aberto. Aqui só a lógica, sem tela (as telas ficam em n3-telas.js):
 *  - window.N3: normalização, criação, tratamento (aba Depois), mescla com o banco, nível;
 *  - window.N3Motor: "Análise de apoio (automática)" local, sem internet e sem IA externa.
 *
 * Dados em rdo.n3[] (uma lista por RDO); fotos em rdo.photos com `n3: { id, fase }`.
 * O relato (descrição, lesão/risco grave, equipamento, local, autor) fica congelado depois de
 * salvo; o que muda é a análise e o tratamento, sempre com histórico.
 * Um N3 nunca some: apagar vira lápide (`apagado: true`) para não ressuscitar na sincronização.
 */
window.N3 = (() => {
  'use strict';

  const LIMITES = Object.freeze({ descricao: 500, curto: 80, acao: 300, nota: 200, historico: 60, analiseBytes: 8192 });

  const STATUS = ['aberto', 'contido', 'corrigido-pendente', 'encaminhado', 'fechado', 'cancelado'];
  const ROTULO_STATUS = Object.freeze({
    aberto: 'Aberto',
    contido: 'Contido (provisório)',
    'corrigido-pendente': 'Corrigido na hora · aguarda conferência',
    encaminhado: 'Encaminhado à segurança',
    fechado: 'Fechado',
    cancelado: 'Cancelado',
  });
  const ENCERRADOS = new Set(['fechado', 'cancelado']);

  const AVISO_FOTO = 'Fotografe só parado, em local seguro e onde a foto é permitida. Evite rosto e crachá na foto.';
  const AVISO_GRAVE = 'Pare a atividade e avise agora o supervisor e a segurança. Este registro não substitui o canal oficial da Vale nem a CAT.';
  const PRIMEIRA_ACAO_GRAVE = 'Pare a atividade e avise agora o supervisor e a segurança';

  // texto de uma linha: sem caracteres de controle, espaços juntos, com limite
  const linha = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  // texto de várias linhas (descrição): mantém a quebra de linha
  const texto = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
  const ehData = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
  const ehInstante = (s) => typeof s === 'string' && s.length <= 40 && !Number.isNaN(Date.parse(s));
  const objeto = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

  function pessoa(p) {
    if (!objeto(p)) return { nome: linha(p, LIMITES.curto), email: '' };
    return { nome: linha(p.nome, LIMITES.curto), email: linha(p.email, 120) };
  }

  function normalizarHistorico(lista) {
    return (Array.isArray(lista) ? lista : []).filter(objeto).slice(-LIMITES.historico).map((h) => ({
      em: ehInstante(h.em) ? h.em : '',
      por: linha(h.por, LIMITES.curto),
      de: STATUS.includes(h.de) ? h.de : '',
      para: STATUS.includes(h.para) ? h.para : '',
      nota: linha(h.nota, LIMITES.nota),
    }));
  }

  function normalizarDepois(d) {
    const x = objeto(d) ? d : {};
    return {
      acao: linha(x.acao, LIMITES.acao),
      responsavel: linha(x.responsavel, LIMITES.curto),
      prazo: ehData(x.prazo) ? x.prazo : '',
      executor: linha(x.executor, LIMITES.curto),
      em: ehInstante(x.em) ? x.em : '',
      historico: normalizarHistorico(x.historico),
    };
  }

  /**
   * Um N3 vindo do aparelho ou do banco, limpo. Devolve null quando não dá para aproveitar
   * (sem id). Campos que esta versão não conhece ficam (outra versão do app pode usar).
   */
  function normalizar(x) {
    if (!objeto(x)) return null;
    const id = linha(x.id, 40);
    if (!id) return null;
    const analise = x.analise && window.N3Motor?.validarAnalise(x.analise).ok ? x.analise : null;
    return {
      ...x,
      id,
      criadoEm: ehInstante(x.criadoEm) ? x.criadoEm : '',
      atualizado: Number.isFinite(Number(x.atualizado)) ? Number(x.atualizado) : 0,
      autor: pessoa(x.autor),
      descricao: texto(x.descricao, LIMITES.descricao),
      grave: x.grave === 'sim' ? 'sim' : 'nao',
      equipamento: linha(x.equipamento, LIMITES.curto),
      local: linha(x.local, LIMITES.curto),
      status: STATUS.includes(x.status) ? x.status : 'aberto',
      analise,
      depois: normalizarDepois(x.depois),
      apagado: x.apagado === true,
    };
  }

  const normalizarLista = (lista) => (Array.isArray(lista) ? lista : []).map(normalizar).filter(Boolean);

  const uid = () => (window.Store?.uid ? window.Store.uid() : Math.random().toString(36).slice(2, 11));
  const agoraIso = (agora) => new Date(agora ?? Date.now()).toISOString();

  /** Relato novo. Devolve { ok, item } ou { ok: false, erro } com o texto para o aviso. */
  function novo({ descricao, grave, equipamento = '', local = '', autor, agora } = {}) {
    const bruto = String(descricao ?? '').trim();
    if (!bruto) return { ok: false, erro: 'Descreva o que viu.' };
    if (bruto.length > LIMITES.descricao) return { ok: false, erro: `A descrição passou de ${LIMITES.descricao} letras. Encurte.` };
    if (grave !== 'sim' && grave !== 'nao') return { ok: false, erro: 'Responda se houve lesão ou risco grave.' };
    const quem = pessoa(autor);
    if (!quem.nome) return { ok: false, erro: 'Sem autor: entre na sua conta ou preencha o dono do RDO.' };
    const quando = Number(agora ?? Date.now());
    const status = grave === 'sim' ? 'encaminhado' : 'aberto';
    return {
      ok: true,
      item: {
        id: uid(),
        criadoEm: agoraIso(quando),
        atualizado: quando,
        autor: quem,
        descricao: texto(bruto, LIMITES.descricao),
        grave,
        equipamento: linha(equipamento, LIMITES.curto),
        local: linha(local, LIMITES.curto),
        status,
        analise: null,
        depois: { ...normalizarDepois(null), historico: [{ em: agoraIso(quando), por: quem.nome, de: '', para: status, nota: 'Registrado' }] },
        apagado: false,
      },
    };
  }

  /** Para fechar: o que foi feito, quem fez e quando. */
  function validarDepois(n3, depois) {
    const d = normalizarDepois(depois);
    if (!objeto(n3)) return { ok: false, erro: 'N3 não encontrado.' };
    if (!d.acao) return { ok: false, erro: 'Escreva a ação feita para fechar.' };
    if (!d.executor) return { ok: false, erro: 'Informe quem executou a ação.' };
    if (!d.em) return { ok: false, erro: 'Falta a data da ação.' };
    return { ok: true, erro: '' };
  }

  const carimbo = (item, agora) => Math.max(Number(agora ?? Date.now()), (Number(item.atualizado) || 0) + 1);

  /**
   * Tratamento (aba Depois). `mudanca`: { status?, acao?, responsavel?, prazo?, executor? }.
   * `quem`: { nome, mestre } — só a conta principal fecha, cancela, reabre e tira de
   * "encaminhado"; o autor só marca contido ou corrigido na hora (que espera conferência).
   */
  function tratar(item, mudanca = {}, { nome = '', mestre = false, nota = '', agora } = {}) {
    const atual = normalizar(item);
    if (!atual) return { ok: false, erro: 'N3 não encontrado.' };
    if (atual.apagado) return { ok: false, erro: 'Este N3 foi apagado.' };
    const por = linha(nome, LIMITES.curto);
    if (!por) return { ok: false, erro: 'Sem nome de quem está alterando.' };
    const de = atual.status;
    const para = mudanca.status === undefined || mudanca.status === '' ? de : mudanca.status;
    if (!STATUS.includes(para)) return { ok: false, erro: 'Situação inválida.' };
    if (!mestre) {
      if (ENCERRADOS.has(de)) return { ok: false, erro: 'Só a conta principal mexe em N3 fechado ou cancelado.' };
      if (para !== de && !(['contido', 'corrigido-pendente'].includes(para) && ['aberto', 'contido'].includes(de))) {
        return { ok: false, erro: 'Você pode marcar só Contido ou Corrigido na hora. Fechar é da conta principal.' };
      }
    }
    const quando = Number(agora ?? Date.now());
    const depois = { ...atual.depois };
    for (const k of ['acao', 'responsavel', 'executor']) {
      if (mudanca[k] !== undefined) depois[k] = linha(mudanca[k], k === 'acao' ? LIMITES.acao : LIMITES.curto);
    }
    if (mudanca.prazo !== undefined) {
      if (mudanca.prazo && !ehData(mudanca.prazo)) return { ok: false, erro: 'Prazo inválido.' };
      depois.prazo = mudanca.prazo || '';
    }
    if (para === 'corrigido-pendente' && !depois.acao) return { ok: false, erro: 'Escreva o que foi corrigido.' };
    if (para === 'corrigido-pendente' && !depois.executor) depois.executor = por;
    if (para !== de || ['acao', 'executor'].some((k) => mudanca[k] !== undefined)) depois.em = agoraIso(quando);
    if (para === 'fechado') {
      const v = validarDepois(atual, depois);
      if (!v.ok) return v;
    }
    const reabriu = ENCERRADOS.has(de) && !ENCERRADOS.has(para);
    const motivo = linha(nota, LIMITES.nota);
    if (reabriu && !motivo) return { ok: false, erro: 'Diga por que está reabrindo (a ação não resolveu?).' };
    if (para === 'cancelado' && !motivo) return { ok: false, erro: 'Diga por que está cancelando.' };
    depois.historico = [...atual.depois.historico, {
      em: agoraIso(quando), por, de, para, nota: motivo || (para === de ? 'Tratamento atualizado' : ''),
    }].slice(-LIMITES.historico);
    return { ok: true, item: { ...atual, status: para, depois, atualizado: carimbo(atual, quando) } };
  }

  /** Grava a análise (o retrato do que o motor sugeriu e do que a pessoa confirmou). */
  function comAnalise(item, analise, agora) {
    const atual = normalizar(item);
    if (!atual || atual.apagado) return { ok: false, erro: 'N3 não encontrado.' };
    const v = window.N3Motor.validarAnalise(analise);
    if (!v.ok) return v;
    return { ok: true, item: { ...atual, analise, atualizado: carimbo(atual, agora) } };
  }

  /** Lápide: o N3 sai das telas, mas fica no RDO para não voltar do banco. Só a conta principal. */
  function apagar(item, { nome = '', mestre = false, agora } = {}) {
    const atual = normalizar(item);
    if (!atual) return { ok: false, erro: 'N3 não encontrado.' };
    if (!mestre) return { ok: false, erro: 'Só a conta principal apaga N3.' };
    const quando = Number(agora ?? Date.now());
    const depois = { ...atual.depois, historico: [...atual.depois.historico, { em: agoraIso(quando), por: linha(nome, LIMITES.curto), de: atual.status, para: atual.status, nota: 'Apagado' }] };
    return { ok: true, item: { ...atual, apagado: true, depois, atualizado: carimbo(atual, quando) } };
  }

  /**
   * Junta a lista do aparelho com a do banco, item por item: vence o carimbo maior; a lápide
   * sempre vence (o N3 apagado não volta).
   */
  function mesclar(local, remoto) {
    const mapa = new Map();
    for (const x of [...normalizarLista(remoto), ...normalizarLista(local)]) {
      const antes = mapa.get(x.id);
      if (!antes) { mapa.set(x.id, x); continue; }
      if (antes.apagado !== x.apagado) { mapa.set(x.id, antes.apagado ? antes : x); continue; }
      if (x.atualizado > antes.atualizado) mapa.set(x.id, x);
    }
    return [...mapa.values()].sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)) || a.id.localeCompare(b.id));
  }

  /**
   * Mescla para a sincronização: a lista junta e se o aparelho tem algo que o banco não tem
   * (N3 novo, mais novo ou lápide daqui). Compara por id, carimbo e lápide, nunca pelo texto
   * do JSON: o banco devolve os documentos em outra ordem e com as chaves em outra ordem, e a
   * comparação por texto pedia reenvio toda vez (um aparelho reenviava para o outro sem fim).
   */
  function juntar(local, remoto) {
    const n3 = mesclar(local, remoto);
    const doBanco = new Map(normalizarLista(remoto).map((x) => [x.id, x]));
    const mudou = n3.some((x) => {
      const b = doBanco.get(x.id);
      return !b || b.atualizado !== x.atualizado || b.apagado !== x.apagado;
    });
    return { n3, mudou };
  }

  const ativos = (rdo) => normalizarLista(rdo?.n3).filter((x) => !x.apagado);
  const vencido = (item, hojeIso) => Boolean(item?.depois?.prazo) && !ENCERRADOS.has(item.status) && item.depois.prazo < hojeIso;
  const encerrado = (item) => ENCERRADOS.has(item?.status);

  /** Matriz 5×5: severidade × probabilidade, 1 a 25. */
  function nivel(severidade, probabilidade) {
    const s = Math.min(5, Math.max(1, Math.round(Number(severidade) || 1)));
    const p = Math.min(5, Math.max(1, Math.round(Number(probabilidade) || 1)));
    const pontos = s * p;
    const rotulo = pontos >= 17 ? 'Crítico' : pontos >= 10 ? 'Alto' : pontos >= 5 ? 'Médio' : 'Baixo';
    return { severidade: s, probabilidade: p, pontos, nivel: rotulo };
  }

  /** Fotos do N3 no RDO (no máximo uma por fase). */
  const fotoDe = (rdo, id, fase) => (rdo?.photos || []).find((p) => p?.n3?.id === id && p.n3.fase === fase) || null;

  return {
    LIMITES, STATUS, ROTULO_STATUS, AVISO_FOTO, AVISO_GRAVE, PRIMEIRA_ACAO_GRAVE,
    normalizar, normalizarLista, novo, validarDepois, tratar, comAnalise, apagar, mesclar, juntar,
    ativos, vencido, encerrado, nivel, fotoDe,
  };
})();

/*
 * Análise de apoio (automática), local. Casa palavras do relato com a base genérica
 * (js/n3-base.js) e sugere até 5 categorias; quem registra confirma ou descarta. Não usa rede
 * nem expressão montada com o texto digitado. O resultado é só apoio: o texto nunca diz
 * que a área está liberada nem que o risco é aceitável.
 */
window.N3Motor = (() => {
  'use strict';

  const MOTOR = 'local-palavras-1';
  const HIERARQUIA = ['eliminacao', 'substituicao', 'engenharia', 'administrativa', 'epi'];
  const NIVEIS = ['Baixo', 'Médio', 'Alto', 'Crítico'];
  const ORIGENS = ['app', 'conferido'];
  const CAMPOS = new Set(['motor', 'baseVersao', 'baseHash', 'em', 'sugestoes', 'confirmadas', 'severidade', 'probabilidade', 'pontos', 'nivel', 'nivelOrigem', 'acoes', 'aviso', 'nadaReconhecido', 'conferidoPor']);
  const MAX_SUGESTOES = 5;
  const MAX_ACOES = 8;
  const AVISO_BASE = 'Sugestão automática do app para apoiar a conversa com o supervisor e a segurança; confira no local.';
  const AVISO_NADA = 'Nada reconhecido no texto não quer dizer que não há risco.';

  const base = () => window.N3Base;
  const porId = () => new Map(base().categorias.map((c) => [c.id, c]));

  // minúsculas, sem acento, só letras/números separados por um espaço
  const normalizar = (s) => ` ${String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim()} `;

  /** FNV-1a de 32 bits: identifica a versão da base gravada no retrato da análise. */
  function hashBase() {
    const s = JSON.stringify(base().categorias);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  /** Quantas palavras da categoria aparecem no texto (começo de palavra ou trecho inteiro). */
  function pontuar(textoNorm, cat) {
    let n = 0;
    for (const p of cat.palavras) {
      const alvo = normalizar(p).trim();
      if (alvo && textoNorm.includes(` ${alvo}`)) n += 1;
    }
    return n;
  }

  /** Sugestões para um relato. Mesma entrada, mesma saída. */
  function sugerir({ descricao = '', contexto = {} } = {}) {
    const t = normalizar([descricao, contexto?.equipamento, contexto?.local].filter(Boolean).join(' ').slice(0, 2000));
    const achadas = base().categorias
      .filter((c) => c.id !== 'outro-risco')
      .map((c, ordem) => ({ id: c.id, nome: c.nome, pontos: pontuar(t, c), ordem }))
      .filter((c) => c.pontos > 0)
      .sort((a, b) => b.pontos - a.pontos || a.ordem - b.ordem)
      .slice(0, MAX_SUGESTOES)
      .map(({ id, nome, pontos }) => ({ id, nome, pontos }));
    return { sugestoes: achadas, nadaReconhecido: achadas.length === 0 };
  }

  /**
   * Retrato da análise: categorias sugeridas e as confirmadas pela pessoa, nível pela matriz e
   * ações na ordem da hierarquia. Lesão ou risco grave força no mínimo Alto e a primeira ação.
   */
  function analisar({ descricao = '', grave = 'nao', confirmadas = [], contexto = {}, agora } = {}) {
    const cats = porId();
    const { sugestoes, nadaReconhecido } = sugerir({ descricao, contexto });
    const ok = [...new Set((Array.isArray(confirmadas) ? confirmadas : []).filter((id) => cats.has(id)))].slice(0, 10);
    const escolhidas = ok.map((id) => cats.get(id));
    let sev = escolhidas.length ? Math.max(...escolhidas.map((c) => c.severidade)) : 3;
    let prob = escolhidas.length ? Math.max(...escolhidas.map((c) => c.probabilidade)) : 3;
    if (grave === 'sim') {
      prob = Math.max(prob, 2);
      while (sev * prob < 10 && sev < 5) sev += 1;
      while (sev * prob < 10 && prob < 5) prob += 1;
    }
    const n = window.N3.nivel(sev, prob);
    const acoes = [];
    const vistos = new Set();
    const por = (tipo, txt) => {
      const k = `${tipo}|${txt}`;
      if (!txt || vistos.has(k) || acoes.length >= MAX_ACOES) return;
      vistos.add(k);
      acoes.push({ tipo, texto: txt });
    };
    if (grave === 'sim') por('administrativa', window.N3.PRIMEIRA_ACAO_GRAVE);
    for (const tipo of HIERARQUIA) escolhidas.forEach((c) => por(tipo, c.acoes?.[tipo]));
    if (!acoes.length) por('administrativa', cats.get('outro-risco').acoes.administrativa);
    return {
      motor: MOTOR,
      baseVersao: base().versao,
      baseHash: hashBase(),
      em: new Date(agora ?? Date.now()).toISOString(),
      sugestoes: sugestoes.map((s) => s.id),
      confirmadas: ok,
      severidade: n.severidade,
      probabilidade: n.probabilidade,
      pontos: n.pontos,
      nivel: n.nivel,
      nivelOrigem: 'app',
      acoes,
      aviso: `${grave === 'sim' ? `${window.N3.AVISO_GRAVE} ` : ''}${AVISO_BASE}${nadaReconhecido ? ` ${AVISO_NADA}` : ''} ${base().aviso}`,
      nadaReconhecido,
    };
  }

  /**
   * Medida de controle escrita por quem trata o N3 (pedido de 16/12/2026), junto das do app.
   * Vai na mesma lista `acoes`, no formato que as versões anteriores e o banco já aceitam.
   */
  function comMedida(analise, { tipo, texto } = {}) {
    const txt = String(texto ?? '').replace(/[<>\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!analise) return { ok: false, erro: 'Confirme os pontos de atenção primeiro.' };
    if (!txt) return { ok: false, erro: 'Escreva a medida de controle.' };
    if (!HIERARQUIA.includes(tipo)) return { ok: false, erro: 'Escolha o tipo da medida.' };
    if (analise.acoes.some((x) => x.texto === txt)) return { ok: false, erro: 'Essa medida já está na lista.' };
    const acoes = analise.acoes.slice();
    if (acoes.length >= MAX_ACOES) {
      // lista cheia: sai a última da base, que volta na leitura pelos pontos confirmados (medidasDe)
      const escritas = new Set(medidasEscritas(analise));
      let i = acoes.length - 1;
      while (i >= 0 && (escritas.has(acoes[i]) || acoes[i].texto === window.N3.PRIMEIRA_ACAO_GRAVE)) i -= 1;
      if (i < 0) return { ok: false, erro: 'Não cabem mais medidas neste N3. Escreva no campo Ação, no tratamento.' };
      acoes.splice(i, 1);
    }
    return { ok: true, analise: { ...analise, acoes: [...acoes, { tipo, texto: txt }] } };
  }

  /** Medidas escritas à mão: as que não são da base nem a primeira ação do caso grave. */
  function medidasEscritas(analise) {
    const daBase = new Set(base().categorias.flatMap((c) => Object.values(c.acoes || {})));
    return (analise?.acoes || []).filter((x) => x.texto !== window.N3.PRIMEIRA_ACAO_GRAVE && !daBase.has(x.texto));
  }

  /**
   * Todas as medidas da análise, sem a primeira ação do caso grave. A lista guardada tem teto
   * (MAX_ACOES) e cortava as últimas, que são justamente administrativas e EPI. Com a mesma
   * base da época, as que faltam voltam pelos pontos confirmados; com base mudada, vale só o
   * que foi guardado, para o registro antigo não ganhar texto novo.
   */
  function medidasDe(analise) {
    if (!analise) return [];
    const guardadas = analise.acoes.filter((x) => x.texto !== window.N3.PRIMEIRA_ACAO_GRAVE);
    const cats = porId();
    const daBase = analise.baseHash === hashBase()
      ? analise.confirmadas.flatMap((id) => HIERARQUIA.map((tipo) => ({ tipo, texto: cats.get(id)?.acoes?.[tipo] }))).filter((x) => x.texto) : [];
    const vistas = new Set();
    return [...daBase, ...guardadas].filter((x) => {
      const k = `${x.tipo}|${x.texto}`;
      return !vistas.has(k) && vistas.add(k);
    });
  }

  /**
   * Pontos de atenção e medidas de controle de um N3, para a tela e para o relatório. Com
   * análise confirmada vale ela; sem, vai a sugestão do texto com `confirmado: false`, para
   * quem lê saber que ninguém conferiu. Nada reconhecido: listas vazias, nunca inventa.
   */
  function pontosEMedidas(item) {
    const cats = porId();
    const contexto = { equipamento: item.equipamento, local: item.local };
    let a = item.analise;
    if (!a) {
      const ids = sugerir({ descricao: item.descricao, contexto }).sugestoes.map((s) => s.id);
      if (ids.length) a = analisar({ descricao: item.descricao, grave: item.grave, confirmadas: ids, contexto });
    }
    const resto = medidasDe(a);
    return {
      confirmado: Boolean(item.analise),
      pontos: (a?.confirmadas || []).map((id) => cats.get(id)).filter(Boolean).map((c) => ({ nome: c.nome, nr: c.nr || '' })),
      // em lesão ou risco grave a primeira ação (parar e avisar) vem antes de tudo
      primeira: item.grave === 'sim' ? window.N3.PRIMEIRA_ACAO_GRAVE : '',
      medidas: HIERARQUIA.map((t) => ({ tipo: ROTULO_HIERARQUIA[t], textos: resto.filter((x) => x.tipo === t).map((x) => x.texto) }))
        .filter((x) => x.textos.length),
    };
  }

  /** Quem pode (conta principal) confere o nível; vira "conferido por pessoa autorizada". */
  function conferir(analise, severidade, probabilidade, nome) {
    const n = window.N3.nivel(severidade, probabilidade);
    return { ...analise, severidade: n.severidade, probabilidade: n.probabilidade, pontos: n.pontos, nivel: n.nivel, nivelOrigem: 'conferido', conferidoPor: String(nome || '').slice(0, 80) };
  }

  const semHtml = (s, max) => typeof s === 'string' && s.length <= max && !/[<>]/.test(s);
  const inteiro = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

  /** Confere um retrato de análise vindo do aparelho ou do banco. */
  function validarAnalise(a) {
    const erro = (e) => ({ ok: false, erro: `Análise inválida: ${e}` });
    if (!a || typeof a !== 'object' || Array.isArray(a)) return erro('formato');
    let tamanho = 0;
    try { tamanho = JSON.stringify(a).length; } catch { return erro('formato'); }
    if (tamanho > window.N3.LIMITES.analiseBytes) return erro('grande demais');
    for (const k of Object.keys(a)) if (!CAMPOS.has(k)) return erro(`campo ${k}`);
    const cats = porId();
    const ids = (l) => Array.isArray(l) && l.length <= 10 && l.every((id) => typeof id === 'string' && cats.has(id));
    if (a.motor !== MOTOR) return erro('motor');
    if (!semHtml(a.baseVersao, 40) || !/^[0-9a-f]{8}$/.test(String(a.baseHash))) return erro('base');
    if (!semHtml(a.em, 40) || Number.isNaN(Date.parse(a.em))) return erro('data');
    if (!ids(a.sugestoes) || !ids(a.confirmadas)) return erro('categoria');
    if (!inteiro(a.severidade, 1, 5) || !inteiro(a.probabilidade, 1, 5) || a.pontos !== a.severidade * a.probabilidade) return erro('matriz');
    if (!NIVEIS.includes(a.nivel) || a.nivel !== window.N3.nivel(a.severidade, a.probabilidade).nivel) return erro('nível');
    if (!ORIGENS.includes(a.nivelOrigem)) return erro('origem');
    if (!Array.isArray(a.acoes) || a.acoes.length > MAX_ACOES
      || !a.acoes.every((x) => x && typeof x === 'object' && Object.keys(x).every((k) => k === 'tipo' || k === 'texto')
        && HIERARQUIA.includes(x.tipo) && semHtml(x.texto, 300))) return erro('ações');
    if (!semHtml(a.aviso, 600)) return erro('aviso');
    if (a.nadaReconhecido !== undefined && typeof a.nadaReconhecido !== 'boolean') return erro('nada reconhecido');
    if (a.conferidoPor !== undefined && !semHtml(a.conferidoPor, 80)) return erro('conferido por');
    return { ok: true, erro: '' };
  }

  const ROTULO_HIERARQUIA = Object.freeze({ eliminacao: 'Eliminar', substituicao: 'Substituir', engenharia: 'Engenharia', administrativa: 'Administrativa', epi: 'EPI' });

  return { MOTOR, HIERARQUIA, ROTULO_HIERARQUIA, sugerir, analisar, comMedida, medidasEscritas, pontosEMedidas, conferir, validarAnalise, hashBase, normalizar };
})();
