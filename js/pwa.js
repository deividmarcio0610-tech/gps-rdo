/*
 * Instalação: registra o service worker, guarda o convite de instalação do
 * Android/Chrome e mostra o passo a passo no iPhone, que não expõe evento.
 */
window.Pwa = (() => {
  'use strict';

  let convite = null;          // BeforeInstallPromptEvent (Android/Chrome)
  let registro = null;         // registro do service worker (para procurar versão nova)
  const ouvintes = [];

  // versão do código deste build; subir junto com o versionName do Gradle e com VERSAO do sw.js
  const VERSAO_APP = '1.24';
  const NATIVO = () => Boolean(window.Capacitor?.isNativePlatform?.());

  /** Endereço https limpo (só a origem) ou '' quando não é um endereço https válido. */
  const origemHttps = (u) => {
    if (typeof u !== 'string' || !u) return '';
    try { const x = new URL(u); return x.protocol === 'https:' ? x.origin : ''; } catch { return ''; }
  };
  // Saída do Firebase (etapa 4): com servidor próprio (js/servidor-config.js), a versão e o APK
  // novos vêm dele, em /apk/. Sem servidor, continua a release do GitHub, como sempre foi.
  const SERVIDOR = origemHttps(window.RDO_SERVIDOR);
  const APK_URL = SERVIDOR
    ? `${SERVIDOR}/apk/GPS-RDO.apk`
    : 'https://github.com/deividmarcio0610-tech/gps-rdo/releases/latest/download/GPS-RDO.apk';
  // Ponte da mudança de endereço: só no link antigo, que manda a pessoa para o endereço novo
  // depois de os RDOs dela estarem no banco (mudarDeEndereco, mais abaixo).
  const NOVO_ENDERECO = origemHttps(window.RDO_NOVO_ENDERECO);

  const instalado = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  const ehIOS = () =>
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    // iPadOS 13+ se apresenta como Mac com toque
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const ehAndroid = () => /android/i.test(navigator.userAgent);

  const notificar = () => ouvintes.forEach((f) => f());

  function registrar() {
    if (!('serviceWorker' in navigator)) return;
    // precisa de https ou localhost; em file:// não há service worker
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;

    // versão nova assumiu (site atualizado ou APK instalado por cima): recarrega uma vez para
    // não ficar mostrando a versão velha até a próxima abertura. Na primeira instalação não.
    const tinhaVersao = Boolean(navigator.serviceWorker.controller);
    let recarregou = false;
    // Recarregar apaga o que está digitado e não foi salvo (uma observação longa, o cadastro
    // com a assinatura desenhada). Se a pessoa está no meio disso, a troca espera ela terminar.
    const emUso = () => {
      if (document.querySelector('.scrim')) return true;
      const foco = document.activeElement;
      if (foco && /^(INPUT|TEXTAREA|SELECT)$/.test(foco.tagName)) return true;
      // cabeçalho e etapas só gravam no botão Salvar: enquanto a tela está aberta, espera
      if (document.querySelector('#screen fieldset.campos:not([disabled])')) return true;
      // tela de entrar/cadastro: só segura se já há algo digitado ou a assinatura desenhada
      const form = document.querySelector('#screen form[data-form]');
      if (!form) return false;
      return [...form.querySelectorAll('input')].some((i) => i.type !== 'file' && i.value)
        || Boolean(form.querySelector('canvas[data-vazia="0"]'));
    };
    const recarregarQuandoDer = () => {
      if (recarregou) return;
      if (emUso()) { mostrarFaixaAtualizacao(); setTimeout(recarregarQuandoDer, 3000); return; }
      recarregou = true;
      // depois de recarregar, o app avisa que se atualizou sozinho (avisarSeAtualizou)
      try { sessionStorage.setItem(CHAVE_ATUALIZOU, '1'); } catch { /* sem aviso, só isso */ }
      location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!tinhaVersao || recarregou) return;
      recarregarQuandoDer();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then((reg) => {
        registro = reg;
        // quando houver versão nova, assume e recarrega (o app não fica na versão velha)
        reg.addEventListener('updatefound', () => {
          const novo = reg.installing;
          novo?.addEventListener('statechange', () => {
            if (novo.state !== 'installed') return;
            if (navigator.serviceWorker.controller) novo.postMessage('ativar-agora');
            notificar();
          });
        });
        // confere agora e logo depois: o primeiro load pode pegar o sw.js em cache do CDN
        checarAtualizacao();
        setTimeout(checarAtualizacao, 60 * 1000);
      }).catch(() => { /* sem service worker o app ainda abre, só não fica offline */ });
    });

    // versão nova publicada com o app aberto: confere ao voltar para ele, ao recuperar a
    // rede e de tempos em tempos (antes só conferia ao carregar a página, uma vez)
    const aoVoltar = () => { if (document.visibilityState === 'visible') checarAtualizacao(); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', checarAtualizacao);
    window.addEventListener('online', checarAtualizacao);
    setInterval(checarAtualizacao, 5 * 60 * 1000);
  }

  /**
   * Botão "Atualizar o app" da tela inicial (pedido de 17/11/2026). No APK: confere a release
   * publicada e, havendo versão nova, abre o download (o Android pede um toque para instalar).
   * No navegador / tela de início: relê o sw.js; havendo versão nova ela entra e o app recarrega.
   */
  async function atualizarAgora() {
    const aviso = (t) => window.UI?.toast?.(t);
    if (!navigator.onLine) { aviso('Sem internet: conecte e toque de novo.'); return 'sem-rede'; }
    if (NATIVO()) {
      const nova = await versaoNovaDoApk();
      if (!nova) { aviso(`Você já está na última versão do app (${VERSAO_APP}).`); return 'em-dia'; }
      aviso(`Baixando a versão ${nova.versao}. Depois toque no arquivo para instalar por cima.`);
      window.open(nova.url, '_system');
      return 'baixando';
    }
    if (!registro) { location.reload(); return 'recarregado'; }
    aviso('Procurando versão nova...');
    try { await registro.update(); } catch { aviso('Não consegui conferir agora. Tente de novo.'); return 'erro'; }
    // achou: o service worker novo instala, assume e a página recarrega sozinha (controllerchange)
    const chegando = registro.installing || registro.waiting;
    if (chegando) {
      chegando.postMessage?.('ativar-agora');
      aviso('Versão nova encontrada. O app vai recarregar.');
      return 'atualizando';
    }
    aviso(`Você já está na última versão${await versaoDoSite().then((v) => (v ? ` (${v})` : ''))}.`);
    return 'em-dia';
  }

  /** Pede ao navegador para reler o sw.js; havendo versão nova, ela entra e a página recarrega. */
  function checarAtualizacao() {
    if (!registro || !navigator.onLine) return Promise.resolve(false);
    return registro.update().then(() => true).catch(() => false);
  }

  function escutarConvite() {
    window.addEventListener('beforeinstallprompt', (evento) => {
      evento.preventDefault();   // segura o mini-banner do Chrome
      convite = evento;
      notificar();
    });
    window.addEventListener('appinstalled', () => {
      convite = null;
      notificar();
    });
  }

  /** Há como instalar agora? (evento do Android ou instrução do iPhone) */
  function podeInstalar() {
    if (instalado()) return false;
    return Boolean(convite) || ehIOS();
  }

  async function instalar() {
    if (convite) {
      convite.prompt();
      const escolha = await convite.userChoice;
      const aceitou = escolha?.outcome === 'accepted';
      if (aceitou) convite = null;
      notificar();
      return aceitou ? 'instalado' : 'recusado';
    }
    return ehIOS() ? 'instrucoes-ios' : 'indisponivel';
  }

  const aoMudar = (f) => { ouvintes.push(f); };

  const CHAVE_ATUALIZOU = 'gps_rdo_atualizou_v1';

  /** Logo depois de o app se atualizar sozinho: avisa, com a versão que entrou. */
  /*
   * Notificação de atualização (pedido de 10/11/2026). O que mudou em cada atualização: aparece
   * uma vez, na primeira abertura depois que a versão nova entra (no navegador, na tela de
   * início ou no APK). Ao publicar uma versão com novidade, acrescente uma linha aqui.
   */
  // A v53 leva a v52 ao APK 1.14 e repete as novidades dela: a v52 ficou poucos minutos no
  // ar, e quem abre o app pula da v51 direto para a v53 (o aviso mostra só a versão que entrou).
  const NOVIDADES_V52 = [
    'Ocorrências agora se chamam Desvios, com os tipos Alteração na programação, Falta de material, Falta de mão de obra, Falta de tempo, Falta ou atraso de documento, Equipamento, Clima e Outro. Toque no desvio para corrigir.',
    'Relatório de Campo: bloco DESVIOS DO DIA logo depois do cabeçalho. No RDO Final os desvios vêm primeiro nas observações, e o resumo do WhatsApp também começa por eles.',
    'Foto da câmera: o PDF espera a foto que ainda está entrando, para ela não ficar fora do Relatório de Campo.',
  ];
  // A v55 leva a v54 ao APK 1.16 e repete as novidades dela, pelo mesmo motivo: a v54 ficou
  // poucos minutos no ar, e quem abre o app pula da v53 direto para a v55.
  const NOVIDADES_V54 = [
    'Equipamentos: o botão Escolher da lista mostra as máquinas da lista do cliente, em grupos e com busca por frota, modelo ou TAG. Marque as do dia e toque em Adicionar marcados. Digitar outro continua para o que não está na lista.',
    'Máquina da lista pode ser salva só com o horímetro; o status fica para depois. O PDF e o WhatsApp mostram o nome e a TAG.',
    'Conta principal: tela Lista de Equipamentos, para importar a planilha (.xlsx). A planilha é lida no próprio aparelho, e vai para o banco só grupo, modelo, frota e TAG.',
  ];
  // A v56 tira a importação do Início (pedido do dono de 25/11/2026) e conta de novo a lista do
  // cliente, agora dizendo que ela só aparece depois que a conta principal importar a planilha:
  // até a v55 ela não tinha chegado a nenhum aparelho.
  // A v57 leva a importação para Minha Conta (pedido do dono de 25/11/2026) e conta de novo o
  // Escolher da lista: a v56 ficou pouco tempo no ar, e quem abre o app pula da v55 direto para a
  // v57. A lista do cliente já está no banco, e cada aparelho a busca sozinho quando tem internet.
  const NOVIDADES = {
    // v69 (29/12/2026): áudio do Tiago de 28/12, equipes Carga e Transporte. Vai também no APK 1.24.
    v69: [
      'Mão de Obra: Equipe 1 e Equipe 2 agora se chamam Carga e Transporte, com as pessoas de cada uma já separadas.',
      'Quem você tinha acrescentado em Equipe 1 ou Equipe 2 aparece em Outros. Para mudar de equipe, tire do Cadastro da equipe e acrescente de novo na equipe certa.',
      'Os RDOs já feitos ficam como estavam.',
    ],
    // v68 (21/12/2026): áudios do Tiago de 18/12, RDO que sumia ao lançar o dia novo por cima e
    // Enviar do N3 escondido no fim da página. Vai também no APK 1.23.
    v68: [
      'Novo botão grande "Novo RDO de hoje" no topo do início. Use ele para começar o RDO de cada dia.',
      'Se o RDO aberto for de outro dia, o início avisa. Antes, trocar a data no cabeçalho do RDO de ontem fazia o dia novo ser lançado por cima dele, e o de ontem sumia.',
      'Agora, ao trocar a data de um RDO que já tem lançamentos, o app pergunta: criar um RDO novo para a data nova (o antigo fica como está) ou corrigir a data deste.',
      'N3 · Segurança: o botão Enviar relatório N3 em PDF agora aparece logo depois dos pontos de atenção, sem precisar descer até o fim.',
    ],
    // v67 (16/12/2026): pedido do dono, filtro por pessoa e data no Controle. Vai também no APK 1.22.
    v67: [
      'Conta principal, Controle de RDO: agora dá para escolher a Pessoa e o Período (hoje, um mês ou as datas que você quiser) e ver os números dela.',
      'Com Todos e um período, aparece uma linha por pessoa com quantos dias fez, quantos não fez e quantos RDOs enviou. Toque na pessoa para ver dia por dia.',
    ],
    // v66 (16/12/2026): pedido do dono, o N3 emite relatório como o RDO. Vai também no APK 1.21.
    v66: [
      'N3 · Segurança: agora emite relatório em PDF no padrão do RDO, de todos os N3 do dia ou de um só. Dá para enviar, abrir ou baixar.',
      'O relatório traz os pontos de atenção de segurança, as medidas de controle, o tratamento, as fotos de antes e depois e o lugar das assinaturas.',
      'Em cada N3 dá para acrescentar uma medida de controle escrita por você. As medidas de EPI, que podiam ficar de fora da lista, agora aparecem sempre.',
    ],
    // v65 (16/12/2026): pedido do dono, anexar foto no N3. Vai também no APK 1.20: quem usa o APK
    // 1.19 (v63) pula a v64 e vê só esta lista, então ela repete o principal da v64.
    v65: [
      'N3 · Segurança: ao registrar, agora dá para Tirar foto ou Anexar foto que já está no aparelho. Dentro de cada N3, as fotos de antes e de depois têm os mesmos dois botões.',
      'Faltou responder algo no registro do N3? A tela volta com o que você já escreveu e com a foto escolhida.',
      'Para quem usa o app Android: entrou também a correção do RDO que não salvava por falta de espaço.',
    ],
    // v64 (14/12/2026): "RDO não salva" com o aviso "Sem espaço" e Controle todo vermelho.
    v64: [
      'RDO que não salvava: a foto não fica mais guardada dentro do RDO quando o aparelho falha ao guardá-la. Ela era a causa do aviso "sem espaço" e travava o RDO inteiro.',
      'Ao abrir, o app tenta tirar de dentro dos RDOs as fotos que ficaram lá, liberando espaço; uma foto que falha não impede as outras.',
      'O aviso agora diz o motivo certo: falta de espaço (com o pedido de fazer a Cópia de Segurança), RDO que não está mais no aparelho ou erro ao salvar.',
      'Controle de RDO: quem enviou o próprio RDO preenchido fica verde, mesmo sem o nome na Mão de Obra (o cartão avisa). Quem está com Falta no próprio RDO continua vermelho.',
    ],
    // A v63 leva a v58 à v62 ao APK 1.19 (pedido do dono de 11/12/2026). Quem usa o APK 1.18
    // pula da v57 direto para a v63 e vê só esta lista, então ela repete o principal.
    v63: [
      'APK 1.19: traz tudo da v58 à v62 (N3 · Segurança, Top 5 desvios e riscos, foto da câmera na hora, Outro nos Desvios, espera por bloqueio na Análise).',
      'N3 · Segurança: novo botão no início para registrar condição insegura, quase-acidente ou risco, com foto, análise de apoio automática e o tratamento (Depois) com histórico.',
      'Fotos do RDO: a foto tirada pela câmera entra no RDO na hora. A descrição e a atividade são pedidas depois e são opcionais.',
      'Desvios: o último tipo da lista é Outro (escrever qual). Análise dos RDOs: Top 5 desvios, Top 5 riscos do N3 e tempo de espera por bloqueio.',
      'Gerar Relatório: o botão verde copia o relatório escrito para colar no WhatsApp; o laranja envia o PDF.',
    ],
    v62: [
      'N3: a sincronização só reenvia o RDO quando o aparelho tem um N3 que o banco não tem. O botão voltar, com um N3 aberto, volta para a lista do N3.',
    ],
    v61: [
      'Fotos do RDO: a foto tirada pela câmera entra no RDO na hora. A descrição e a atividade são pedidas depois e são opcionais (antes, fechar a folha da descrição perdia a foto).',
      'Análise dos RDOs: Top 5 desvios (o Outro conta pelo que foi escrito) e, no painel N3, Top 5 riscos. Também no PDF do resumo e nas abas Top 5 desvios e Top 5 N3 da planilha.',
    ],
    v60: [
      'N3 · Segurança: cada N3 agora fica guardado à parte no banco, com regras que conferem quem pode fechar, cancelar e reabrir (só a conta principal). O relato não muda depois de salvo, nem no banco.',
    ],
    v59: [
      'N3 · Segurança: novo botão no início para registrar condição insegura, quase-acidente ou risco, com foto, análise de apoio automática e o tratamento (Depois) com histórico.',
      'Análise dos RDOs: novo painel N3 com levantamentos por dia, situação, nível, categoria e quem mais registrou. Na planilha, abas N3 e N3 por pessoa.',
    ],
    v58: [
      'Desvios: o último tipo da lista é Outro (escrever qual). Escolha Outro e escreva o desvio na linha Qual desvio?. Na planilha da Análise o que foi escrito sai na coluna Outro (escrito).',
      'Análise dos RDOs: tempo de espera por bloqueio no período, com gráfico por dia, por justificativa e a lista de cada bloqueio. Também na planilha, nas abas Bloqueios e Bloqueio por dia.',
      'Gerar Relatório: o botão verde copia o relatório escrito para colar no WhatsApp; o laranja envia o PDF.',
    ],
    v57: [
      'APK 1.18: traz a escolha de equipamentos pela lista do cliente.',
      'Equipamentos: o botão Escolher da lista mostra as máquinas da lista do cliente, em grupos e com busca por frota, modelo ou TAG. Marque as do dia e toque em Adicionar marcados. Digitar outro serve para o que não está na lista. A lista chega sozinha ao aparelho quando ele tem internet.',
      NOVIDADES_V54[1],
      'Conta principal: para trocar a lista de equipamentos, toque em Minha Conta e depois em Importar planilha de equipamentos. O botão saiu de Equipamentos, que ficou só para escolher as máquinas do RDO. A planilha é lida no próprio aparelho, e vai para o banco só grupo, modelo, frota e TAG.',
    ],
    v56: [
      'APK 1.17: traz a escolha de equipamentos pela lista do cliente.',
      'Equipamentos: quando a lista do cliente chegar ao aparelho, aparece o botão Escolher da lista, com as máquinas em grupos e busca por frota, modelo ou TAG. Marque as do dia e toque em Adicionar marcados. Digitar outro serve para o que não está na lista. Enquanto a lista não chega, tudo segue como antes.',
      NOVIDADES_V54[1],
      'Conta principal: para importar a planilha (.xlsx), toque em Equipamentos e depois em Importar planilha (o botão saiu do Início). A planilha é lida no próprio aparelho, e vai para o banco só grupo, modelo, frota e TAG. Depois de gravar, a lista chega aos aparelhos da equipe que estiverem com internet, quando abrirem Equipamentos.',
    ],
    v55: [
      'APK 1.16: traz a lista de equipamentos do cliente (v54).',
      ...NOVIDADES_V54,
    ],
    v54: [...NOVIDADES_V54],
    v53: [
      'APK 1.14: traz tudo da v50 à v52 (Envio Rápido ao Supervisor, Desvios, foto da câmera no Relatório de Campo).',
      ...NOVIDADES_V52,
    ],
    v52: [...NOVIDADES_V52],
    v50: [
      'Colaborador: quadradinho Envio Rápido ao Supervisor sobe o RDO para o banco e abre o resumo no WhatsApp do supervisor (o número fica guardado). Na conta principal o envio pelo WhatsApp segue em RDOs da Equipe, no relatório do dia ou do período.',
    ],
    v49: [
      'APK 1.13: traz tudo até a v48 (Análise e Galeria no topo do início, Resumo Rápido pelo WhatsApp).',
    ],
    v48: [
      'Início: quadradinho Resumo Rápido (WhatsApp) manda o texto do RDO aberto direto para o WhatsApp.',
    ],
    v47: [
      'Início: Análise dos RDOs subiu para o grupo de quadradinhos do topo, ao lado de Galeria de Fotos.',
    ],
    v46: [
      'APK 1.12: traz tudo da v42 à v45 (Controle de RDO por qualquer parte do nome, Galeria e Análise no início).',
    ],
    v45: [
      'Início: Análise dos RDOs virou um quadradinho, igual aos outros do painel.',
    ],
    v44: [
      'Início: a Galeria de Fotos fica ao lado de Fotos do RDO (saiu do fim da lista).',
    ],
    v43: [
      'Controle de RDO: qualquer parte do nome na Mão de Obra (primeiro, segundo ou terceiro nome) conta como feito. Quando o nome é só uma parte, tem grafia diferente ou serve para mais de uma conta, o cartão verde mostra "Conferir" com o nome como está no RDO.',
    ],
    v42: [
      'Controle de RDO: nome só com o primeiro nome na Mão de Obra conta como feito quando só uma conta tem esse nome; grafia diferente (Thiago/Tiago, Luiz/Luis, Rossi/Rosi) também conta. Quem ficar vermelho mostra o nome parecido achado no RDO para conferir.',
    ],
    v40: [
      'Controle de RDO: só fica verde quem tem o nome na Mão de Obra (sem Falta) de algum RDO do dia, o próprio ou o de outra pessoa.',
      'Análise: resumo em tópicos curtos, destaques (atividade mais rotineira, preventiva x corretiva, equipamento mais atendido, mão de obra do dia) e PDF do resumo.',
      'Fotos: ao anexar, escolha a atividade. A conta principal tem a Galeria de fotos, por dia e atividade, com botão para salvar no telefone.',
    ],
    v39: [
      'Controle de RDO: nome da Mão de Obra que serve para mais de uma conta não marca ninguém como entregue; Falta num RDO e presença em outro do mesmo dia conta pelo RDO em que a pessoa está presente.',
    ],
    v38: [
      'Controle de RDO: quem está na Mão de Obra do RDO de outra pessoa (sem Falta) já conta como entregue, com o nome de quem enviou.',
    ],
    v37: [
      'Botão "Atualizar o app" na tela inicial: confere e instala a versão nova na hora.',
      'Análise dos RDOs (conta principal): números de todos os RDOs da equipe, tarefas executadas e em andamento, equipamentos parados, horas paradas, ocorrências, por pessoa e por dia, com exportação para Excel.',
      'Nº do RDO muda na hora em que a data do cabeçalho é trocada.',
      'Nº da OS agora é obrigatório na tarefa.',
      'PDF com nome padrão: "RDO 20261028-01 - NOME - 28-10-2026".',
      'Assinatura acompanha o dedo mesmo quando a tela muda de tamanho.',
    ],
    v36: [
      'App Android 1.10: traz os relatórios novos (Relatório de Campo na folha do RDO Final com as fotos em anexo; RDO Final sem fotos).',
    ],
    v35: [
      'Relatório de Campo agora sai na mesma folha do RDO Final, com as fotos do campo em anexo logo depois.',
      'RDO Final sai sem fotos: as fotos vão só no Relatório de Campo.',
      'Blocos de OM sem linhas por dentro: a descrição corre livre, logo abaixo do título.',
      'Linhas dos horários mais baixas, com mais espaço para a descrição das OMs.',
    ],
    v34: [
      'Cadastro funciona sem internet: a conta é criada no aparelho e vai para o banco sozinha quando o sinal voltar.',
    ],
    v33: [
      'Horário ADM de todos: 07:30 às 16:30, com 1 hora de almoço, já preenchido em Etapas do Dia.',
      'Espera por bloqueio: lançada em Etapas do Dia, o tempo sai sozinho do fim da execução.',
      'Tela de entrar e de cadastro mais fáceis (mostrar a senha, cadastro em 3 passos).',
      'O app avisa quando se atualiza e, no Android, quando há versão nova para instalar.',
    ],
  };
  const CHAVE_VISTA = 'gps_rdo_versao_vista_v1';

  /** Versão ("v33") escrita no sw.js que acompanha este app; '' se não der para ler. */
  async function versaoDoArquivo() {
    try {
      const r = await fetch('sw.js', { cache: 'no-store' });
      const m = /gps-rdo-(v\d+)/.exec(await r.text());
      return m ? m[1] : '';
    } catch { return ''; }
  }

  /** Faixa no alto da tela: versão nova pronta, esperando a pessoa terminar o que digita. */
  function mostrarFaixaAtualizacao() {
    if (document.getElementById('faixa-atualizacao')) return;
    const faixa = document.createElement('div');
    faixa.id = 'faixa-atualizacao';
    faixa.className = 'faixa-atualizacao';
    faixa.setAttribute('role', 'status');
    faixa.innerHTML = '<span>Versão nova do app pronta. Salve o que está fazendo; o app se atualiza sozinho.</span>'
      + '<button type="button" class="btn primary">Atualizar agora</button>';
    faixa.querySelector('button').addEventListener('click', () => {
      try { sessionStorage.setItem(CHAVE_ATUALIZOU, '1'); } catch { /* segue */ }
      location.reload();
    });
    document.body.appendChild(faixa);
  }

  /**
   * Primeira abertura depois de uma atualização: mostra o que mudou. Compara a versão que
   * está no aparelho com a última que a pessoa já viu; na primeira instalação só anota.
   */
  async function avisarSeAtualizou() {
    try { sessionStorage.removeItem(CHAVE_ATUALIZOU); } catch { /* nada */ }
    // sem service worker (painel de teste, WebView antiga) a versão vem do próprio sw.js
    const site = (await versaoDoSite()) || (await versaoDoArquivo());
    const atual = site || `app-${VERSAO_APP}`;
    let vista = '';
    try { vista = localStorage.getItem(CHAVE_VISTA) || ''; } catch { vista = ''; }
    try { localStorage.setItem(CHAVE_VISTA, atual); } catch { /* aparece de novo depois */ }
    if (!vista || vista === atual) return;
    const lista = NOVIDADES[site] || [];
    const titulo = `App atualizado${site ? ` (${site}${NATIVO() ? `, versão ${VERSAO_APP}` : ''})` : ` (versão ${VERSAO_APP})`}`;
    if (!lista.length || !window.UI?.sheet) { window.UI?.toast?.(`${titulo}.`); return; }
    // não abre por cima de outra folha nem no meio de uma digitação: aí fica só o aviso curto
    if (window.UI?.haFolhaAberta?.() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) {
      window.UI.toast(`${titulo}.`);
      return;
    }
    await window.UI.sheet({
      title: titulo,
      text: `O que mudou: ${lista.map((l) => `• ${l}`).join('  ')}`,
      fields: [],
      submit: 'Entendi',
    });
  }

  /*
   * APK: o Android não deixa um app se reinstalar sozinho; o máximo é avisar e abrir o
   * download, e a pessoa toca em "Instalar" (os RDOs ficam: instala por cima). Pedido de
   * 10/11/2026: o aviso aparece sozinho ao abrir o app e ao voltar para ele, não só em
   * Minha Conta. "Depois" adia aquela versão até o dia seguinte.
   */
  const CHAVE_APK_ADIADO = 'gps_rdo_apk_adiado_v1';
  let perguntandoApk = false;
  async function oferecerApkNovo() {
    if (!NATIVO() || perguntandoApk) return;
    const nova = await versaoNovaDoApk();
    if (!nova) return;
    const hoje = new Date().toISOString().slice(0, 10);
    let adiado = '';
    try { adiado = localStorage.getItem(CHAVE_APK_ADIADO) || ''; } catch { adiado = ''; }
    if (adiado === `${nova.versao}|${hoje}`) return;
    // não interrompe quem está digitando ou com uma folha aberta: tenta de novo depois
    if (window.UI?.haFolhaAberta?.() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    perguntandoApk = true;
    try {
      const sim = await window.UI.sheet({
        title: `Atualização do app: versão ${nova.versao}`,
        text: `Este aparelho está com a versão ${VERSAO_APP}. Toque em "Baixar e instalar": o arquivo GPS-RDO.apk é baixado e o Android pede para instalar por cima. Os RDOs deste aparelho ficam.`,
        fields: [],
        submit: 'Baixar e instalar',
      });
      if (sim) window.open(nova.url, '_system');
      else { try { localStorage.setItem(CHAVE_APK_ADIADO, `${nova.versao}|${hoje}`); } catch { /* pergunta de novo */ } }
    } finally {
      perguntandoApk = false;
    }
  }

  /*
   * Mudança de endereço do link (saída do Firebase). Os RDOs do navegador ficam guardados no
   * endereço antigo e não passam sozinhos para o novo: só vão pelo banco. Por isso a pessoa só é
   * mandada para o endereço novo quando nada dela ficou para trás: sem RDO no aparelho, ou com
   * conta e tudo enviado. Faltando algo, o app tenta enviar e, se não der, avisa e fica onde está.
   * O APK não muda de endereço (os RDOs dele ficam em https://localhost).
   * Devolve 'fica' (nada a fazer), 'espera' (tenta de novo depois) ou 'muda'.
   */
  const CHAVE_MUDANCA_AVISO = 'gps_rdo_mudanca_aviso_v1';
  let mudando = false;
  async function mudarDeEndereco() {
    if (NATIVO() || !NOVO_ENDERECO || location.origin === NOVO_ENDERECO || mudando) return 'fica';
    if (window.UI?.haFolhaAberta?.() || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return 'espera';
    mudando = true;
    try {
      const conta = window.Conta;
      const temRdo = (window.Store?.rdos?.length || 0) > 0;
      let recusados = 0;
      if (temRdo) {
        if (!conta?.ativo?.()) {
          avisarMudancaUmaVez('sem-conta', 'O GPS-RDO vai mudar de endereço', 'Os RDOs deste aparelho só passam para o endereço novo pela sua conta. Entre ou crie a conta em Minha Conta: os RDOs sobem para o banco e depois o app muda sozinho.');
          return 'espera';
        }
        if (navigator.onLine === false) return 'espera';
        await conta.enviarTudo({ silencioso: true, completo: true });
        if (conta.pendentes().length) {
          avisarMudancaUmaVez('pendente', 'O GPS-RDO vai mudar de endereço', 'Ainda há RDO deste aparelho esperando envio. Assim que todos subirem para o banco, o app muda de endereço sozinho. Nada é perdido.');
          return 'espera';
        }
        recusados = conta.comErro?.().length || 0;
      }
      const sim = await window.UI.sheet({
        title: 'O GPS-RDO mudou de endereço',
        text: `O endereço novo é ${NOVO_ENDERECO.replace(/^https:\/\//, '')}.${temRdo ? ' Seus RDOs já estão no banco e aparecem lá quando você entrar na conta.' : ''}${recusados ? ` ${recusados} RDO(s) recusado(s) pelo banco continuam só neste endereço antigo.` : ''} Se o app estiver na tela de início, instale de novo pelo endereço novo.`,
        fields: [],
        submit: 'Abrir o endereço novo',
      });
      if (!sim) return 'espera';
      location.replace(`${NOVO_ENDERECO}/`);
      return 'muda';
    } finally {
      mudando = false;
    }
  }

  /** Aviso da mudança que não deu para fazer agora: uma vez por motivo e por dia. */
  function avisarMudancaUmaVez(motivo, titulo, texto) {
    const marca = `${motivo}|${new Date().toISOString().slice(0, 10)}`;
    try {
      if (localStorage.getItem(CHAVE_MUDANCA_AVISO) === marca) return;
      localStorage.setItem(CHAVE_MUDANCA_AVISO, marca);
    } catch { /* sem espaço: avisa assim mesmo */ }
    window.UI?.sheet?.({ title: titulo, text: texto, fields: [], submit: 'Entendi' })?.catch?.(() => {});
  }

  /** Chamado uma vez pelo app.js depois da primeira tela: avisos de atualização. */
  function iniciarAvisos() {
    avisarSeAtualizou().catch(() => {});
    if (!NATIVO() && NOVO_ENDERECO) {
      setTimeout(() => { mudarDeEndereco().catch(() => {}); }, 2500);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') mudarDeEndereco().catch(() => {});
      });
      window.addEventListener('online', () => { mudarDeEndereco().catch(() => {}); });
    }
    if (!NATIVO()) return;
    setTimeout(() => { oferecerApkNovo().catch(() => {}); }, 2500);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') oferecerApkNovo().catch(() => {});
    });
  }

  /**
   * No APK não há atualização silenciosa: o Android só instala outro APK com confirmação.
   * Aqui só se descobre se a versão publicada é mais nova que este build, para avisar.
   * Com servidor próprio: {"versao":"1.21"} em <servidor>/apk/versao.json. Sem: release do GitHub.
   */
  async function versaoNovaDoApk() {
    if (!NATIVO() || !navigator.onLine) return null;
    try {
      const r = SERVIDOR
        ? await fetch(`${SERVIDOR}/apk/versao.json?x=${Date.now()}`, { cache: 'no-store' })
        : await fetch('https://api.github.com/repos/deividmarcio0610-tech/gps-rdo/releases/latest', { cache: 'no-store' });
      if (!r.ok) return null;
      const dados = await r.json();
      const tag = String((SERVIDOR ? dados.versao : dados.tag_name) || '').replace(/^v/i, '');
      if (!/^\d+(\.\d+)*$/.test(tag)) return null;
      const numero = (v) => String(v).split('.').map((n) => Number(n) || 0);
      const [a, b] = [numero(tag), numero(VERSAO_APP)];
      for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0) ? { versao: tag, url: APK_URL } : null;
      }
      return null;
    } catch { return null; }
  }

  /**
   * Qual publicação do site está guardada neste aparelho ("v30"). O número do app (1.7) só
   * muda junto com o APK; este muda a cada publicação, e é ele que mostra se a atualização chegou.
   */
  async function versaoDoSite() {
    try {
      const numeros = (await caches.keys())
        .map((nome) => /^gps-rdo-v(\d+)$/.exec(nome))
        .filter(Boolean)
        .map((m) => Number(m[1]));
      return numeros.length ? `v${Math.max(...numeros)}` : '';
    } catch { return ''; }
  }

  return {
    registrar, escutarConvite, podeInstalar, instalar, aoMudar, instalado, ehIOS, ehAndroid,
    checarAtualizacao, atualizarAgora, versao: () => VERSAO_APP, apkUrl: APK_URL, versaoNovaDoApk, versaoDoSite, iniciarAvisos, oferecerApkNovo,
    mudarDeEndereco, novoEndereco: NOVO_ENDERECO,
    NOVIDADES,
  };
})();
