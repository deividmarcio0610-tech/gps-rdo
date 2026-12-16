/*
 * Qual banco o app usa (saída do Firebase, decisão do dono em 14/12/2026).
 *
 * Sem `window.RDO_SERVIDOR`: Firebase (js/nuvem.js), como sempre foi.
 * Com `window.RDO_SERVIDOR` em texto: servidor próprio na VPS (js/nuvem-api.js).
 *   ''                                -> o mesmo endereço de onde o app abriu
 *   'https://rdo.dvdswap.com.br'     -> outro endereço (precisa estar na lista de origens do servidor)
 * Com `window.RDO_NOVO_ENDERECO` (só no link antigo, github.io): continua no Firebase, envia os
 * RDOs do navegador e, com tudo no banco, manda a pessoa ao endereço novo (js/pwa.js).
 * Só muda na virada (etapa 4), com OK do dono, por tools/virada-app.mjs.
 */
