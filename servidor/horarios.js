// Contas de data e de horários livres. Não acessa o banco.
const FUSO = "America/Sao_Paulo";
const relogio = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
});

/** Data e minutos de agora em São Paulo, qualquer que seja o fuso do servidor. */
export function agoraEmSaoPaulo(instante = new Date()) {
  const p = Object.fromEntries(relogio.formatToParts(instante).map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, minutos: Number(p.hour) * 60 + Number(p.minute) };
}

// O UTC aqui serve só para fazer conta com dias, sem horário de verão no caminho
const emUTC = (data) => new Date(`${data}T00:00:00Z`);
const texto = (d) => d.toISOString().slice(0, 10);
export const diaDaSemana = (data) => emUTC(data).getUTCDay();
export function somarDias(data, n) {
  const d = emUTC(data);
  d.setUTCDate(d.getUTCDate() + n);
  return texto(d);
}

/** Último dia aberto: o fim do último mês, contando o atual. */
export function ultimoDiaAberto(hoje, mesesAbertos) {
  const [ano, mes] = hoje.split("-").map(Number);
  return texto(new Date(Date.UTC(ano, mes - 1 + mesesAbertos, 0)));
}

export const paraHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const cruza = (inicioA, fimA, inicioB, fimB) => inicioA < fimB && inicioB < fimA;

/**
 * Inícios livres (em minutos) de um dia para um atendimento com a duração dada.
 * `folgas` e `ocupados` são só os desse dia; `expediente` é o da semana inteira.
 */
export function iniciosLivres({ data, duracao, agora, configuracao, expediente, folgas, ocupados }) {
  if (data < agora.data || data > ultimoDiaAberto(agora.data, configuracao.meses_abertos)) return [];
  const semana = diaDaSemana(data);
  const livres = [];

  for (const periodo of expediente) {
    if (periodo.dia_semana !== semana) continue;
    for (let inicio = periodo.inicio_min; inicio + duracao <= periodo.fim_min; inicio += configuracao.passo_min) {
      const fim = inicio + duracao;
      if (data === agora.data && inicio <= agora.minutos) continue;
      if (folgas.some((f) => cruza(inicio, fim, f.inicio_min, f.fim_min))) continue;
      if (ocupados.some((o) => cruza(inicio, fim + configuracao.intervalo_min, o.inicio_min, o.livre_em_min))) continue;
      livres.push(inicio);
    }
  }
  return livres.sort((a, b) => a - b);
}
