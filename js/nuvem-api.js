/*
 * Banco na VPS (rdo-api), no lugar do Firebase (decisão do dono em 14/12/2026).
 *
 * Mesmo `window.Nuvem` do js/nuvem.js, com as mesmas funções e os mesmos códigos de erro que
 * o js/conta.js confere. Só vale quando js/servidor-config.js define `window.RDO_SERVIDOR`
 * (texto: endereço do servidor; vazio = o mesmo endereço do app). Sem isso, o Firebase segue.
 *
 * A sessão fica num cookie HttpOnly que o servidor põe: o app não vê nem guarda token nenhum.
 * Aqui só fica, para abrir sem sinal, qual conta estava logada (id e e-mail).
 * As regras (quem lê e grava o quê, N3) são conferidas no servidor e no banco (RLS).
 */
(() => {
  'use strict';

  const BASE = window.RDO_SERVIDOR;
  if (typeof BASE !== 'string') return;
  const RAIZ = `${BASE.replace(/\/+$/, '')}/api`;

  window.Nuvem = (() => {
    const MESTRE = 't_oliveira@gpssa.com.br';
    const CHAVE_CONTA = 'gps_rdo_api_conta_v1';

    let usuario = lerConta();
    let perfilCache = null;
    let iniciando = null;
    let iniciado = false;
    const ouvintes = [];

    function lerConta() {
      try {
        const x = JSON.parse(localStorage.getItem(CHAVE_CONTA) || 'null');
        return x && typeof x.uid === 'string' ? { uid: x.uid, email: String(x.email || ''), emailVerified: x.emailVerified === true } : null;
      } catch { return null; }
    }
    function gravarConta() {
      try {
        if (usuario) localStorage.setItem(CHAVE_CONTA, JSON.stringify(usuario));
        else localStorage.removeItem(CHAVE_CONTA);
      } catch { /* sem espaço: só não abre logado sem sinal */ }
    }

    const configurado = () => true;
    const atual = () => usuario;

    // ------------------------------------------------------------ conversa com o servidor

    const MENSAGENS = {
      'auth/invalid-credential': 'E-mail ou senha não conferem.',
      'auth/email-already-in-use': 'Já existe uma conta com este e-mail.',
      'auth/weak-password': 'A senha precisa de pelo menos 6 caracteres.',
      'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos e tente de novo.',
      'auth/wrong-password': 'A senha atual não confere.',
      'auth/network-request-failed': 'Sem conexão. Tente quando tiver internet.',
      'permission-denied': 'O banco recusou a gravação (regras do banco).',
      unavailable: 'Sem conexão com o banco. Tente quando tiver internet.',
      'deadline-exceeded': 'O banco demorou para responder. Tente de novo com sinal melhor.',
      'sem-sessao': 'Entre na sua conta.',
      'invalid-argument': 'O banco recusou os dados enviados.',
      'not-found': 'Não encontrado no banco.',
      'token-invalido': 'Link vencido ou já usado. Peça outro.',
    };
    // códigos do servidor para os códigos que o resto do app já conhece (os do Firebase)
    const DO_SERVIDOR = {
      credenciais: 'auth/invalid-credential',
      'email-em-uso': 'auth/email-already-in-use',
      'muitas-tentativas': 'auth/too-many-requests',
      'senha-atual': 'auth/wrong-password',
      'permission-denied': 'permission-denied',
      origem: 'permission-denied',
      invalido: 'invalid-argument',
      'grande-demais': 'invalid-argument',
      'nao-encontrado': 'not-found',
      'sem-sessao': 'sem-sessao',
      indisponivel: 'unavailable',
      interno: 'unavailable',
      'token-invalido': 'token-invalido',
    };

    function erroCom(codigo, mensagem) {
      const erro = new Error(mensagem || MENSAGENS[codigo] || 'Não foi possível falar com o banco.');
      erro.codigo = codigo;
      return erro;
    }

    /**
     * Um pedido ao servidor, com prazo: com sinal fraco o celular diz que tem rede e nada passa;
     * estourou o prazo, conta como falha de rede e a fila do app tenta de novo depois.
     */
    async function pedir(metodo, caminho, corpo, { ms = 30000, login = false } = {}) {
      const controle = new AbortController();
      const relogio = setTimeout(() => controle.abort(), ms);
      let r;
      try {
        // O fetch do CapacitorHttp (APK) ignora o signal: a corrida garante o prazo do mesmo jeito.
        const parou = new Promise((_, falhar) => {
          controle.signal.addEventListener('abort', () => falhar(new Error('prazo')), { once: true });
        });
        r = await Promise.race([parou, fetch(RAIZ + caminho, {
          method: metodo,
          credentials: 'include',
          cache: 'no-store',
          // x-rdo-app: no APK o pedido sai pelo Android sem Origin; o servidor aceita por este cabeçalho
          headers: corpo !== undefined ? { 'content-type': 'application/json', 'x-rdo-app': '1' } : { 'x-rdo-app': '1' },
          body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
          signal: controle.signal,
        })]);
      } catch (e) {
        if (controle.signal.aborted) throw erroCom('deadline-exceeded');
        throw erroCom(login ? 'auth/network-request-failed' : 'unavailable');
      } finally {
        clearTimeout(relogio);
      }
      let dados = null;
      try { dados = await r.json(); } catch { dados = null; }
      if (r.ok) return dados;
      const codigo = DO_SERVIDOR[dados?.erro] || (r.status >= 500 || r.status === 429 ? 'unavailable' : 'invalid-argument');
      const erro = erroCom(r.status === 429 ? 'auth/too-many-requests' : codigo,
        codigo === 'unavailable' || codigo === 'invalid-argument' ? undefined : (MENSAGENS[codigo] || dados?.mensagem));
      erro.resposta = dados;
      // o servidor diz que a sessão acabou (prazo, troca de senha em outro aparelho): sai aqui também
      if (codigo === 'sem-sessao' && usuario) definir(null);
      throw erro;
    }

    // ------------------------------------------------------------ sessão e perfil

    function definir(p, { avisar = true } = {}) {
      const antes = usuario?.uid || null;
      usuario = p ? { uid: p.uid, email: String(p.email || '').toLowerCase(), emailVerified: p.emailVerificado === true } : null;
      perfilCache = p ? perfilDe(p) : null;
      gravarConta();
      if (avisar && iniciado && antes !== (usuario?.uid || null)) {
        ouvintes.forEach((cb) => { try { cb(usuario); } catch { /* um ouvinte não derruba os outros */ } });
      }
    }

    function perfilDe(p) {
      const email = String(p.email || '').toLowerCase();
      return {
        id: p.uid,
        email,
        nome: p.nome || email,
        funcao: p.funcao || '',
        assinatura: p.assinatura || '',
        facial: p.facial || '',
        deveTrocarSenha: p.deveTrocarSenha === true,
        // a conta principal quem decide é o servidor (e-mail do supervisor, confirmado)
        mestre: p.mestre === true,
      };
    }

    /** Descobre no servidor quem está logado. Sem sinal, vale a conta guardada no aparelho. */
    function iniciar() {
      if (iniciando) return iniciando;
      iniciando = (async () => {
        try {
          const p = await pedir('GET', '/perfil', undefined, { ms: 15000 });
          definir(p, { avisar: false });
        } catch (e) {
          if (e.codigo === 'sem-sessao') definir(null, { avisar: false });
          // sem sinal: segue com a conta guardada, como o Firebase fazia
        }
        iniciado = true;
        return {};
      })();
      return iniciando;
    }

    /** Avisa quem está logado: uma vez ao abrir e de novo a cada entrada ou saída. */
    function aoMudar(cb) {
      ouvintes.push(cb);
      iniciar().then(() => cb(usuario)).catch(() => {});
    }

    async function sessaoPronta() {
      await iniciar();
      return usuario;
    }

    async function perfil({ recarregar = false } = {}) {
      await iniciar();
      const u = atual();
      if (!u) return null;
      if (perfilCache && perfilCache.id === u.uid && !recarregar) return perfilCache;
      try {
        const p = await pedir('GET', '/perfil', undefined, { ms: 20000 });
        definir(p);
        return perfilCache;
      } catch (e) {
        if (e.codigo === 'sem-sessao') return null;
        // não deu para ler agora (sem sinal): vale o que já se sabia
        if (perfilCache && perfilCache.id === u.uid) return perfilCache;
        throw e;
      }
    }

    async function cadastrar({ nome, email, senha, assinatura, funcao, facial }) {
      await iniciar();
      const p = await pedir('POST', '/cadastrar', {
        nome: String(nome || '').trim(),
        email: String(email || '').trim().toLowerCase(),
        senha,
        funcao: String(funcao || '').trim(),
        assinatura: assinatura || '',
        facial: facial || '',
      }, { ms: 25000, login: true });
      definir(p);
      return perfilCache;
    }

    async function entrar(email, senha) {
      await iniciar();
      const p = await pedir('POST', '/entrar', { email: String(email || '').trim().toLowerCase(), senha },
        { ms: 25000, login: true });
      definir(p);
      return perfilCache;
    }

    async function sair() {
      try { await pedir('POST', '/sair', {}, { ms: 10000 }); } catch { /* sem rede: a sessão local já sai */ }
      definir(null);
    }

    /** Link de senha nova por e-mail (o servidor manda; a resposta é a mesma com ou sem conta). */
    async function esqueci(email) {
      await pedir('POST', '/esqueci', { email: String(email || '').trim().toLowerCase() }, { login: true });
    }

    async function trocarSenha(atualSenha, nova) {
      await iniciar();
      if (!atual()) throw new Error('Entre de novo para trocar a senha.');
      await pedir('POST', '/trocar-senha', { atual: atualSenha, nova }, { login: true });
      perfilCache = null;
    }

    async function salvarPerfil(campos) {
      await iniciar();
      if (!atual()) throw new Error('Entre na sua conta.');
      // o servidor só aceita nome, função, assinatura e rosto; o resto que vier é ignorado lá
      const p = await pedir('PUT', '/perfil', {
        ...(campos?.nome !== undefined ? { nome: String(campos.nome) } : {}),
        ...(campos?.funcao !== undefined ? { funcao: String(campos.funcao) } : {}),
        ...(campos?.assinatura !== undefined ? { assinatura: String(campos.assinatura || '') } : {}),
        ...(campos?.facial !== undefined ? { facial: String(campos.facial || '') } : {}),
      });
      definir(p);
      return perfilCache;
    }

    const mestre = async () => Boolean((await perfil())?.mestre);

    // ------------------------------------------------------------ RDOs

    const idDoc = (dono, rdoId) => `${dono}__${rdoId}`;
    const rota = (docId) => `/rdos/${encodeURIComponent(docId)}`;

    /** JSON do RDO sem as imagens (as fotos têm lugar próprio). */
    function semImagens(rdo) {
      const copia = JSON.parse(JSON.stringify(rdo));
      (copia.photos || []).forEach((p) => { delete p.data; });
      ['_docId', '_donoNome', '_baixado', '_fora'].forEach((k) => delete copia[k]);
      // N3 tem registro próprio, conferido pelo servidor
      delete copia.n3;
      return copia;
    }

    const registro = (rdo) => ({
      number: String(rdo.number || '').slice(0, 60),
      date: String(rdo.date || '').slice(0, 10),
      status: String(rdo.status || 'draft').slice(0, 30),
      atualizado: Math.floor(Number(rdo.atualizado)) || Date.now(),
      json: JSON.stringify(semImagens(rdo)),
    });

    // Quais fotos de cada RDO já estão no banco, por posição: docId -> [id da foto no aparelho]
    const chaveFotos = (uid) => `gps_rdo_fotos_nuvem_v1:${uid}`;
    function fotosEnviadas(uid) {
      try { return JSON.parse(localStorage.getItem(chaveFotos(uid)) || '{}'); } catch { return {}; }
    }
    function marcarFotosEnviadas(uid, docId, ids) {
      const mapa = fotosEnviadas(uid);
      if (ids) mapa[docId] = ids;
      else delete mapa[docId];
      try { localStorage.setItem(chaveFotos(uid), JSON.stringify(mapa)); } catch { /* sem espaço: sobe de novo */ }
    }
    const idsDasFotos = (rdo) => (rdo.photos || []).map((p) => p?.foto || p?.id
      || (p?.data ? `d:${String(p.data).length}:${p.timestamp || ''}` : null));

    function marcarFotosNoBanco(docId, rdo) {
      const u = atual();
      if (u) marcarFotosEnviadas(u.uid, docId, idsDasFotos(rdo));
    }
    function esquecerFotos(docId) {
      const u = atual();
      if (u) marcarFotosEnviadas(u.uid, docId, null);
    }

    const LIMITE_FOTO = 900000;

    /** Sobe só as fotos novas ou que mudaram de lugar, uma por pedido; a anotação segue foto a foto. */
    async function enviarFotos(docId, rdo, uid) {
      const fotos = rdo.photos || [];
      const ids = idsDasFotos(rdo);
      const antes = fotosEnviadas(uid)[docId] || [];
      const iguais = ids.length === antes.length && ids.every((id, i) => id && id === antes[i]);
      if (iguais) return 0;
      const feitas = antes.slice(0, ids.length);
      let n = 0;
      for (let i = 0; i < fotos.length; i += 1) {
        if (ids[i] && ids[i] === antes[i]) continue;
        let imagem = await (window.Fotos?.imagem?.(fotos[i]) || Promise.resolve(fotos[i]?.data || null));
        if (imagem) {
          if (imagem.length > LIMITE_FOTO && window.Fotos?.encolher) {
            imagem = await window.Fotos.encolher(imagem, LIMITE_FOTO).catch(() => imagem);
          }
          await pedir('PUT', `${rota(docId)}/fotos/${i}`, { dados: imagem }, { ms: 90000 });
          n += 1;
        }
        feitas[i] = ids[i];
        marcarFotosEnviadas(uid, docId, feitas.slice());
      }
      // fotos apagadas no aparelho também saem do banco (o lugar de cada uma é a posição)
      if (antes.length > fotos.length) {
        await pedir('DELETE', `${rota(docId)}/fotos?desde=${fotos.length}`, undefined, { ms: 30000 });
      }
      marcarFotosEnviadas(uid, docId, ids);
      return n;
    }

    // ------------------------------------------------------------ N3

    const chaveN3 = (uid) => `gps_rdo_n3_nuvem_v1:${uid}`;
    function n3Enviados(uid) {
      try { return JSON.parse(localStorage.getItem(chaveN3(uid)) || '{}') || {}; } catch { return {}; }
    }
    const recusados = new Map();

    function camposN3(x, dono, rdo) {
      return {
        id: x.id, dono, rdoId: String(rdo.id || ''), data: String(rdo.date || ''),
        criadoEm: x.criadoEm, atualizado: Number(x.atualizado) || 0,
        autor: { nome: x.autor.nome, email: x.autor.email },
        descricao: x.descricao, grave: x.grave, equipamento: x.equipamento, local: x.local,
        status: x.status, analise: x.analise || null, depois: x.depois, apagado: x.apagado === true,
      };
    }
    function itemDoBanco(dados) {
      const x = { ...(dados || {}) };
      ['dono', 'rdoId', 'data'].forEach((k) => delete x[k]);
      return window.N3 ? window.N3.normalizar(x) : x;
    }

    /**
     * Sobe os N3 que mudaram. O que o servidor recusa (o relato não muda; só a conta principal
     * fecha, cancela, reabre e apaga) não trava o resto: a versão do banco volta ao aparelho.
     */
    async function enviarN3(docId, rdo, dono, uid) {
      recusados.delete(docId);
      const itens = window.N3 ? window.N3.normalizarLista(rdo.n3) : [];
      if (!itens.length) return;
      const mapa = n3Enviados(uid);
      const feitos = { ...(mapa[docId] || {}) };
      const voltaram = [];
      for (const x of itens) {
        if (Number(feitos[x.id]) === x.atualizado) continue;
        try {
          await pedir('PUT', `${rota(docId)}/n3/${encodeURIComponent(x.id)}`, camposN3(x, dono, rdo));
        } catch (e) {
          if (e.codigo !== 'permission-denied') throw e;
          if (e.resposta?.atual) voltaram.push(itemDoBanco(e.resposta.atual));
        }
        feitos[x.id] = x.atualizado;
      }
      mapa[docId] = feitos;
      try { localStorage.setItem(chaveN3(uid), JSON.stringify(mapa)); } catch { /* reenvia na próxima */ }
      if (voltaram.length) recusados.set(docId, voltaram.filter(Boolean));
    }

    const n3Recusados = (docId) => recusados.get(docId) || [];

    async function n3De(docId) {
      await iniciar();
      const r = await pedir('GET', `${rota(docId)}/n3`);
      return (r?.n3 || []).map(itemDoBanco).filter(Boolean);
    }

    async function publicar(rdo) {
      await iniciar();
      const u = atual();
      if (!u) throw new Error('Entre na sua conta.');
      const docId = idDoc(u.uid, rdo.id);
      await pedir('PUT', rota(docId), registro(rdo), { ms: 45000 });
      await enviarFotos(docId, rdo, u.uid);
      await enviarN3(docId, rdo, u.uid, u.uid);
      return docId;
    }

    /** A conta principal grava a correção no RDO de outra pessoa; o dono é mantido. */
    async function publicarComo(dono, rdo) {
      await iniciar();
      const u = atual();
      if (!u) throw new Error('Entre na sua conta.');
      if (!(await mestre())) throw new Error('Só a conta principal corrige RDO dos outros.');
      const docId = idDoc(dono, rdo.id);
      await pedir('PUT', rota(docId), registro(rdo), { ms: 45000 });
      await enviarFotos(docId, rdo, u.uid);
      await enviarN3(docId, rdo, dono, u.uid);
      return docId;
    }

    function registroDe(x) {
      let json = null;
      try { json = JSON.parse(x.json || 'null'); } catch { json = null; }
      return { docId: x.docId, dono: x.dono, email: x.email, nome: x.nome, atualizado: Number(x.atualizado) || 0, json };
    }
    const listaDe = (rdos) => (rdos || []).map(registroDe).filter((x) => x.json && x.json.id);

    /** RDOs da própria conta. A lista sempre vem do servidor (`doServidor`). */
    async function meusRdos() {
      await iniciar();
      const u = atual() || (await sessaoPronta());
      if (!u) throw erroCom('sem-sessao');
      const r = await pedir('GET', '/rdos?meus=1');
      const lista = listaDe(r?.rdos);
      lista.doServidor = true;
      lista.uid = u.uid;
      return lista;
    }

    async function umRdo(docId) {
      await iniciar();
      try {
        const x = registroDe(await pedir('GET', rota(docId), undefined, { ms: 20000 }));
        return x.json ? x : null;
      } catch (e) {
        if (e.codigo === 'not-found') return null;
        throw e;
      }
    }

    /** Todos os RDOs (conta principal), opcionalmente por data de/até (AAAA-MM-DD). */
    async function todos(de, ate, { n3 = false } = {}) {
      await iniciar();
      const q = new URLSearchParams();
      if (de) q.set('de', de);
      if (ate) q.set('ate', ate);
      if (n3) q.set('n3', '1');
      const r = await pedir('GET', `/rdos?${q}`, undefined, { ms: 45000 });
      const lista = listaDe(r?.rdos).sort((a, b) => String(a.json.number).localeCompare(String(b.json.number)));
      lista.forEach((x) => { x.json.n3 = (n3 && r?.n3?.[x.docId] ? r.n3[x.docId] : []).map(itemDoBanco).filter(Boolean); });
      lista.doServidor = true;
      return lista;
    }

    /** Contas cadastradas (só a conta principal; as outras recebem "permission-denied"). */
    async function usuarios() {
      await iniciar();
      const r = await pedir('GET', '/usuarios');
      return (r || []).map((x) => {
        const email = String(x.email || '').toLowerCase();
        return {
          id: x.id,
          nome: String(x.nome || '').trim() || email || 'sem nome',
          email,
          funcao: String(x.funcao || '').trim(),
          mestre: x.mestre === true,
          criado: Number(x.criado) || 0,
        };
      });
    }

    /** Imagens de um RDO, cada uma na posição da foto dela (posição sem imagem fica vazia). */
    async function fotosDe(docId) {
      await iniciar();
      const r = await pedir('GET', `${rota(docId)}/fotos`, undefined, { ms: 120000 });
      const lista = [];
      (r?.fotos || []).forEach((dados, i) => { if (dados) lista[i] = dados; });
      return lista;
    }

    /** Apaga o RDO e as fotos dele (o servidor apaga as fotos junto). */
    async function apagar(docId) {
      await iniciar();
      await pedir('DELETE', rota(docId));
      esquecerFotos(docId);
    }

    // ------------------------------------------------------------ lista de equipamentos

    const CAMPOS_EQUIPAMENTO = ['grupo', 'modelo', 'frota', 'tag'];

    async function listaEquipamentos() {
      await iniciar();
      if (!atual()) throw erroCom('sem-conta', 'Entre na sua conta.');
      const r = await pedir('GET', '/config/equipamentos', undefined, { ms: 20000 });
      const x = r?.lista;
      if (!x) return null;
      return {
        itens: Array.isArray(x.itens) ? x.itens : [],
        total: Number(x.total) || 0,
        atualizado: Number(x.atualizado) || 0,
        por: String(x.por || ''),
        pendente: false,
      };
    }

    async function salvarListaEquipamentos(itens) {
      await iniciar();
      if (!atual()) throw new Error('Entre na sua conta.');
      const eu = await perfil().catch(() => null);
      if (!eu?.mestre) throw erroCom('permission-denied', 'Só a conta principal grava a lista de equipamentos.');
      const lista = (Array.isArray(itens) ? itens : []).slice(0, 1000)
        .map((x) => Object.fromEntries(CAMPOS_EQUIPAMENTO.map((k) => [k, String(x?.[k] ?? '').slice(0, 200)])));
      const r = await pedir('PUT', '/config/equipamentos', { itens: lista });
      return r.lista;
    }

    return {
      configurado, emulador: false, iniciar, aoMudar, atual,
      perfil, cadastrar, entrar, sair, esqueci, trocarSenha, salvarPerfil, mestre,
      publicar, publicarComo, n3De, n3Recusados, meusRdos, umRdo, todos, usuarios, sessaoPronta, fotosDe, apagar, idDoc,
      marcarFotosNoBanco, esquecerFotos,
      listaEquipamentos, salvarListaEquipamentos,
      MESTRE,
    };
  })();
})();
