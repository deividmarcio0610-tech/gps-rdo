/*
 * Base de categorias do N3 (pedido de 03/12/2026): lista GENÉRICA de perigos de campo, usada
 * pelo motor local (js/n3.js) para sugerir categorias a partir do relato. Não tem nome de
 * cliente, RAC, TAG nem procedimento interno: só o tipo do perigo, a NR pelo número e nome, e
 * ações na ordem da hierarquia da NR-1 (eliminar, substituir, engenharia, administrativa, EPI).
 *
 * BASE NÃO REVISADA PELA SEGURANÇA — USO SOMENTE EM TESTE. Antes de valer para a equipe, a
 * Segurança precisa conferir as palavras, os números de severidade/probabilidade e as ações.
 *
 * Palavras: minúsculas, sem acento; casam com o começo de uma palavra do relato ("escorreg"
 * casa com "escorregou"). Frase com espaço casa com o trecho inteiro.
 * severidade e probabilidade: 1 a 5 (ponto de partida; quem confere o nível pode mudar).
 */
window.N3Base = (() => {
  'use strict';

  const categorias = [
    { id: 'queda-altura', nome: 'Trabalho em altura / queda de nível', nr: 'NR-35 (Trabalho em Altura)', severidade: 5, probabilidade: 3,
      palavras: ['altura', 'andaime', 'escada', 'telhado', 'plataforma', 'cinto', 'talabarte', 'borda', 'guarda corpo', 'guarda-corpo', 'cair de', 'caiu de', 'linha de vida'],
      acoes: { eliminacao: 'Fazer o serviço do chão quando der.', engenharia: 'Guarda-corpo, plataforma ou linha de vida no ponto.', administrativa: 'Permissão de trabalho em altura e pessoa treinada.', epi: 'Cinto tipo paraquedista com talabarte duplo ancorado.' } },
    { id: 'queda-mesmo-nivel', nome: 'Escorregão, tropeço ou queda no mesmo nível', nr: 'NR-1 (Disposições Gerais e Gerenciamento de Riscos Ocupacionais)', severidade: 2, probabilidade: 3,
      palavras: ['escorreg', 'tropec', 'piso', 'buraco', 'molhado', 'lama', 'desnivel', 'oleo no chao', 'derrapa'],
      acoes: { eliminacao: 'Limpar o derramamento ou tapar o buraco.', engenharia: 'Corrigir o piso e a drenagem.', administrativa: 'Sinalizar o trecho até a correção.', epi: 'Calçado com solado antiderrapante.' } },
    { id: 'queda-objetos', nome: 'Queda ou projeção de materiais', nr: 'NR-18 (Segurança e Saúde no Trabalho na Indústria da Construção)', severidade: 4, probabilidade: 3,
      palavras: ['objeto', 'material solto', 'ferramenta solta', 'projec', 'estilhac', 'arremess', 'cair em cima', 'despenc'],
      acoes: { eliminacao: 'Tirar o material solto do alto.', engenharia: 'Rodapé, tela ou amarração do material.', administrativa: 'Isolar a área embaixo do serviço.', epi: 'Capacete com jugular e óculos.' } },
    { id: 'carga-suspensa', nome: 'Içamento e carga suspensa', nr: 'NR-11 (Transporte, Movimentação, Armazenagem e Manuseio de Materiais)', severidade: 5, probabilidade: 2,
      palavras: ['icament', 'guindaste', 'munck', 'ponte rolante', 'talha', 'eslinga', 'cinta', 'carga suspensa', 'manilha', 'gancho', 'patesca'],
      acoes: { engenharia: 'Acessórios de içamento inspecionados e dentro da carga.', administrativa: 'Plano de içamento, sinaleiro e área isolada; ninguém sob a carga.', epi: 'Capacete, luva e calçado de proteção.' } },
    { id: 'maquinas-partes-moveis', nome: 'Partes móveis de máquinas', nr: 'NR-12 (Segurança no Trabalho em Máquinas e Equipamentos)', severidade: 5, probabilidade: 3,
      palavras: ['correia', 'polia', 'engrenag', 'rolo', 'transportador', 'prensa', 'protecao fixa', 'sem protecao', 'aprision', 'esmag', 'eixo'],
      acoes: { eliminacao: 'Parar e bloquear a máquina antes de mexer.', engenharia: 'Recolocar ou instalar a proteção fixa.', administrativa: 'Só mexer com a máquina bloqueada e a energia zero conferida.', epi: 'Roupa justa, sem adorno solto.' } },
    { id: 'energia-eletrica', nome: 'Eletricidade', nr: 'NR-10 (Segurança em Instalações e Serviços em Eletricidade)', severidade: 5, probabilidade: 2,
      palavras: ['eletric', 'choque', 'fio', 'cabo desencapado', 'painel', 'quadro eletrico', 'energizad', 'tensao', 'tomada', 'faisc'],
      acoes: { eliminacao: 'Desenergizar o circuito.', engenharia: 'Fechar painel e trocar cabo danificado.', administrativa: 'Serviço só por pessoa autorizada em NR-10.', epi: 'Luva isolante e vestimenta adequada.' } },
    { id: 'energia-perigosa', nome: 'Energia não bloqueada', nr: 'NR-12 (Segurança no Trabalho em Máquinas e Equipamentos)', severidade: 5, probabilidade: 3,
      palavras: ['bloqueio', 'cadeado', 'desenergiz', 'etiqueta', 'travamento', 'energia residual', 'partiu sozinh', 'ligou sozinh'],
      acoes: { eliminacao: 'Bloquear todas as energias com cadeado e etiqueta.', engenharia: 'Ponto de bloqueio em cada fonte de energia.', administrativa: 'Testar a energia zero antes de começar.', epi: 'EPI da tarefa.' } },
    { id: 'equipamento-movel', nome: 'Veículos e equipamentos móveis', nr: 'NR-22 (Segurança e Saúde Ocupacional na Mineração)', severidade: 5, probabilidade: 3,
      palavras: ['caminhao', 'carregadeira', 'escavadeira', 'empilhadeira', 'veiculo', 'atropel', 'marcha a re', 'trafego', 'trator', 'retroescavadeira', 'colisao', 'bateu'],
      acoes: { eliminacao: 'Separar a rota de pedestre da rota dos equipamentos.', engenharia: 'Barreira física e alarme de ré funcionando.', administrativa: 'Contato visual com o operador antes de passar.', epi: 'Colete refletivo.' } },
    { id: 'espaco-confinado', nome: 'Espaço confinado', nr: 'NR-33 (Segurança e Saúde nos Trabalhos em Espaços Confinados)', severidade: 5, probabilidade: 2,
      palavras: ['espaco confinado', 'tanque', 'silo', 'galeria', 'bueiro', 'tubulao', 'vaso fechado', 'chute'],
      acoes: { eliminacao: 'Fazer o serviço de fora quando der.', engenharia: 'Ventilação e medição de gases contínua.', administrativa: 'Permissão de entrada, vigia e plano de resgate.', epi: 'Detector de gases e equipamento de resgate.' } },
    { id: 'trabalho-quente', nome: 'Trabalho a quente e incêndio', nr: 'NR-23 (Proteção Contra Incêndios)', severidade: 4, probabilidade: 3,
      palavras: ['solda', 'macaric', 'esmerilh', 'oxicorte', 'fogo', 'incendio', 'chama', 'fagulha', 'brasa'],
      acoes: { eliminacao: 'Tirar o material que pega fogo de perto.', engenharia: 'Anteparo e manta contra fagulha.', administrativa: 'Permissão de trabalho a quente e extintor no local.', epi: 'Avental, luva de raspa e máscara de solda.' } },
    { id: 'produtos-quimicos', nome: 'Produtos químicos', nr: 'NR-26 (Sinalização e Identificação de Segurança)', severidade: 4, probabilidade: 3,
      palavras: ['quimic', 'acido', 'solvente', 'vazament', 'derramament', 'produto', 'soda', 'diesel', 'combustivel', 'oleo'],
      acoes: { eliminacao: 'Conter o vazamento.', substituicao: 'Trocar por produto menos perigoso quando houver.', engenharia: 'Bacia de contenção e ventilação.', administrativa: 'Ler a ficha do produto (FDS) e rotular a embalagem.', epi: 'Luva e óculos indicados na FDS.' } },
    { id: 'pressao', nome: 'Pressão e linhas hidráulicas', nr: 'NR-13 (Caldeiras, Vasos de Pressão, Tubulações e Tanques Metálicos de Armazenamento)', severidade: 4, probabilidade: 2,
      palavras: ['pressao', 'mangueira', 'hidraul', 'ar comprimido', 'compressor', 'vaso de pressao', 'estour', 'chicote', 'pressurizad'],
      acoes: { eliminacao: 'Despressurizar antes de abrir.', engenharia: 'Trava de mangueira e proteção na conexão.', administrativa: 'Conferir a pressão zero antes de mexer.', epi: 'Óculos e protetor facial.' } },
    { id: 'ruido', nome: 'Ruído', nr: 'NR-15 (Atividades e Operações Insalubres)', severidade: 2, probabilidade: 4,
      palavras: ['ruido', 'barulho', 'protetor auricular', 'zumbido'],
      acoes: { engenharia: 'Enclausurar ou afastar a fonte do barulho.', administrativa: 'Reduzir o tempo perto da fonte.', epi: 'Protetor auricular.' } },
    { id: 'poeira', nome: 'Poeira e fumos', nr: 'NR-15 (Atividades e Operações Insalubres)', severidade: 3, probabilidade: 4,
      palavras: ['poeira', 'particulad', 'fumaca', 'fumos', 'po de', 'nevoa'],
      acoes: { engenharia: 'Umectar ou aspirar na fonte.', administrativa: 'Trabalhar a favor do vento.', epi: 'Respirador adequado à poeira.' } },
    { id: 'calor', nome: 'Calor e sol', nr: 'NR-15 (Atividades e Operações Insalubres)', severidade: 3, probabilidade: 3,
      palavras: ['calor', 'sol forte', 'desidrat', 'insolacao', 'temperatura alta', 'mal estar', 'tontura'],
      acoes: { engenharia: 'Cobertura ou sombra no posto.', administrativa: 'Pausa, revezamento e água por perto.', epi: 'Roupa de manga longa e protetor solar.' } },
    { id: 'ergonomia', nome: 'Esforço físico e postura', nr: 'NR-17 (Ergonomia)', severidade: 2, probabilidade: 4,
      palavras: ['peso', 'postura', 'levantar', 'carregar', 'esforco', 'coluna', 'agachad', 'torcao', 'repetitiv'],
      acoes: { eliminacao: 'Usar meio mecânico para mover a peça.', engenharia: 'Carrinho, talha ou apoio na altura certa.', administrativa: 'Dividir a carga entre duas pessoas e fazer pausa.' } },
    { id: 'ferramentas', nome: 'Ferramentas manuais e portáteis', nr: 'NR-12 (Segurança no Trabalho em Máquinas e Equipamentos)', severidade: 3, probabilidade: 3,
      palavras: ['ferramenta', 'marreta', 'lixadeira', 'furadeira', 'improvis', 'chave de', 'disco', 'serra', 'corte', 'cortou'],
      acoes: { eliminacao: 'Tirar de uso a ferramenta danificada ou improvisada.', engenharia: 'Ferramenta certa para a tarefa, com proteção.', administrativa: 'Inspecionar a ferramenta antes do uso.', epi: 'Luva e óculos.' } },
    { id: 'epi', nome: 'EPI ausente ou inadequado', nr: 'NR-6 (Equipamento de Proteção Individual)', severidade: 3, probabilidade: 3,
      palavras: ['epi', 'capacete', 'oculos', 'luva', 'bota', 'sem protecao', 'sem cinto', 'mascara', 'respirador'],
      acoes: { administrativa: 'Parar até a pessoa estar com o EPI certo.', epi: 'Entregar e orientar o uso do EPI da tarefa.' } },
    { id: 'organizacao', nome: 'Organização e limpeza do local', nr: 'NR-1 (Disposições Gerais e Gerenciamento de Riscos Ocupacionais)', severidade: 2, probabilidade: 3,
      palavras: ['bagunc', 'desorganiz', 'entulho', 'sujeira', 'obstru', 'passagem bloqueada', 'lixo', 'sucata'],
      acoes: { eliminacao: 'Tirar o que não serve do local.', administrativa: 'Arrumar e limpar ao fim de cada etapa.' } },
    { id: 'sinalizacao-isolamento', nome: 'Isolamento e sinalização de área', nr: 'NR-26 (Sinalização e Identificação de Segurança)', severidade: 3, probabilidade: 3,
      palavras: ['isolament', 'sinaliz', 'fita zebrada', 'cone', 'area isolada', 'placa', 'sem isolamento'],
      acoes: { engenharia: 'Barreira física na área.', administrativa: 'Isolar e sinalizar antes de começar.' } },
    { id: 'talude-geotecnia', nome: 'Talude, rocha solta ou desmoronamento', nr: 'NR-22 (Segurança e Saúde Ocupacional na Mineração)', severidade: 5, probabilidade: 2,
      palavras: ['talude', 'rocha', 'desmoron', 'deslizament', 'bancada', 'choco', 'trinca', 'erosao', 'barranco'],
      acoes: { eliminacao: 'Afastar pessoas e equipamentos do pé do talude.', engenharia: 'Bate-choco ou contenção.', administrativa: 'Avaliação da geotecnia antes de voltar à área.' } },
    { id: 'outro-risco', nome: 'Outro risco / Não sei', nr: '', severidade: 3, probabilidade: 3, palavras: [],
      acoes: { administrativa: 'Descrever o risco ao supervisor e à segurança para avaliação.' } },
  ];

  const versao = '2026.12.03-teste';
  return Object.freeze({ versao, revisada: false, aviso: 'Base genérica não revisada pela Segurança — uso somente em teste.', categorias });
})();
