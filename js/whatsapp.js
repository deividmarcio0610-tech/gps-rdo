/* Resumo do RDO em texto para envio por WhatsApp, no lugar do PDF. */
window.Whatsapp = (() => {
  'use strict';

  const fmtDate = (iso) => {
    const [a, m, d] = String(iso || '').slice(0, 10).split('-');
    return a ? `${d}/${m}/${a}` : '—';
  };

  const linha = (rotulo, valor) => (valor ? `${rotulo}: ${valor}` : null);

  // Desvios no resumo (pedido de 24/11/2026): lista curta para caber no limite de 1400
  // caracteres; o texto inteiro de cada desvio vai no PDF.
  const MAX_DESVIOS = 5;
  const curto = (valor, max) => {
    const t = String(valor || '').trim().replace(/\s+/g, ' ');
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  };

  /** Texto curto e legível no celular: sem tabelas, com marcadores simples. */
  function resumo(rdo) {
    const partes = [];

    partes.push(`*RELATÓRIO DIÁRIO DE OBRA*`);
    partes.push(`RDO ${rdo.number}`);
    // só o que foi preenchido; o contrato fixo saiu (a mina vai no Local)
    partes.push([fmtDate(rdo.date), rdo.shift && `Turno ${rdo.shift}`, rdo.weather].filter(Boolean).join(' · '));
    if (rdo.maintenanceType) partes.push(`Tipo: ${rdo.maintenanceType}`);
    if (rdo.location) partes.push(`Local: ${rdo.location}`);
    if (rdo.startTime || rdo.endTime) partes.push(`Horário: ${rdo.startTime || '—'} às ${rdo.endTime || '—'}`);
    if (rdo.supervisor) partes.push(`Supervisor: ${rdo.supervisor}`);

    // DESVIOS DO DIA logo depois do cabeçalho; o dado continua em rdo.occurrences
    const desvios = rdo.occurrences || [];
    partes.push('');
    if (!desvios.length) {
      partes.push('*DESVIOS DO DIA*');
      partes.push('Sem desvios');
    } else {
      partes.push(`*DESVIOS DO DIA* (${desvios.length})`);
      desvios.slice(0, MAX_DESVIOS).forEach((o) => {
        const quando = [o.time, curto(o.location, 40)].filter(Boolean).join(' · ');
        partes.push(`• ${window.Store?.tipoDesvio?.(o) || o.type || 'Sem tipo'}: ${curto(o.description, 100)}${quando ? ` (${quando})` : ''}`);
      });
      const mais = desvios.length - MAX_DESVIOS;
      if (mais > 0) partes.push(`… e mais ${mais} ${mais > 1 ? 'desvios' : 'desvio'} no PDF do RDO`);
    }

    const presentes = rdo.workforce.filter((w) => w.status === 'Presente');
    if (presentes.length) {
      const comHoras = presentes.filter((w) => w.hours != null && w.hours !== '');
      const horas = comHoras.reduce((s, w) => s + (Number(w.hours) || 0), 0);
      partes.push('');
      // total de horas só quando alguém digitou horas
      partes.push(`*MÃO DE OBRA* (${presentes.length} presente${presentes.length > 1 ? 's' : ''}${comHoras.length ? ` · ${horas}h` : ''})`);
      presentes.forEach((w) => {
        const detalhe = [w.role, w.team].filter(Boolean).join(' · ');
        const horas = w.hours == null || w.hours === '' ? '' : ` (${Number(w.hours) || 0}h)`;
        partes.push(`• ${w.name}${detalhe ? ` — ${detalhe}` : ''}${horas}`);
      });
      const faltas = rdo.workforce.filter((w) => w.status !== 'Presente');
      if (faltas.length) partes.push(`Faltas: ${faltas.map((w) => w.name).join(', ')}`);
    }

    if (rdo.equipmentList.length) {
      partes.push('');
      partes.push(`*EQUIPAMENTOS* (${rdo.equipmentList.length})`);
      rdo.equipmentList.forEach((e) => {
        const horas = Math.max(0, (Number(e.hoursEnd) || 0) - (Number(e.hoursStart) || 0));
        const horimetro = e.hoursStart || e.hoursEnd ? ` · ${e.hoursStart ?? 0}h→${e.hoursEnd ?? 0}h (${horas}h)` : '';
        // equipamento escolhido da lista ainda sem status: sai sem o travessão vazio. Sem modelo,
        // o nome já é a TAG: ela não sai duas vezes.
        const tag = e.code && e.code !== e.name ? ` (${e.code})` : '';
        partes.push(`• ${e.name}${tag}${e.status ? ` — ${e.status}` : ''}${horimetro}`);
      });
    }

    if (rdo.tasks.length) {
      partes.push('');
      partes.push(`*ATIVIDADES REALIZADAS* (${rdo.tasks.length})`);
      rdo.tasks.forEach((t) => {
        // o campo já costuma vir como "OS-4472": evita "OS OS-4472"
        const etiqueta = t.os ? (/^os\b/i.test(t.os) ? `${t.os} — ` : `OS ${t.os} — `) : '';
        const tipo = t.maintenanceType ? `[${t.maintenanceType}] ` : '';
        partes.push(`• ${tipo}${etiqueta}${t.description} (${Number(t.progress) || 0}%)`);
      });
    }

    const paradas = rdo.stoppages || [];
    if (paradas.length && window.Store?.minutosParada) {
      const total = paradas.reduce((s, p) => s + window.Store.minutosParada(p), 0);
      partes.push('');
      partes.push(`*HORAS PARADAS* (${window.Store.fmtHoras(total)})`);
      paradas.forEach((p) => {
        partes.push(`• ${p.reason}: ${p.start} às ${p.end} (${window.Store.fmtHoras(window.Store.minutosParada(p))})${p.note ? ` — ${p.note}` : ''}`);
      });
    }

    // N3 (pedido de 03/12/2026): só quantos e a situação; o relato não vai para o WhatsApp
    const n3 = window.N3 ? window.N3.ativos(rdo) : [];
    if (n3.length) {
      const porStatus = new Map();
      n3.forEach((x) => porStatus.set(x.status, (porStatus.get(x.status) || 0) + 1));
      partes.push('');
      partes.push(`*N3*: ${n3.length} registrado(s) (${[...porStatus].map(([s, n]) => `${n} ${window.N3.ROTULO_STATUS[s] || s}`).join(', ')})`);
    }

    const fotosRdo = (rdo.photos || []).filter((p) => !p?.n3);
    if (fotosRdo.length) {
      partes.push('');
      partes.push(`Fotos: ${fotosRdo.length} (vão no PDF do RDO)`);
    }

    if (rdo.notes) {
      partes.push('');
      partes.push(`*OBSERVAÇÕES*`);
      partes.push(rdo.notes);
    }

    return partes.join('\n');
  }

  /** Abre o WhatsApp com o resumo. Número vazio abre o seletor de contato. */
  function enviar(rdo, telefone = '') {
    const texto = encodeURIComponent(resumo(rdo));
    const numero = String(telefone || '').replace(/\D/g, '');
    const url = numero
      ? `https://wa.me/${numero}?text=${texto}`
      : `https://wa.me/?text=${texto}`;
    if (window.Capacitor?.isNativePlatform?.()) {
      // no APK o WebView não abre janela nova: navegar para o link faz o Capacitor chamar o WhatsApp por intent
      window.location.href = url;
    } else {
      window.open(url, '_blank', 'noopener');
    }
    return url;
  }

  async function copiar(rdo) {
    const texto = resumo(rdo);
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      const area = document.createElement('textarea');
      area.value = texto;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      area.remove();
      // a área de transferência é bloqueada em alguns contextos (iframe sem
      // permissão, http). Aí devolvemos o texto para o usuário copiar à mão.
      return ok ? true : texto;
    }
  }

  return { resumo, enviar, copiar };
})();
