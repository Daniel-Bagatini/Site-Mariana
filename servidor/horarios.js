// Contas de data e de horários livres. Não acessa o banco.
// Os servidores usam UTC; tudo o que é "agora" precisa passar por agoraEmSaoPaulo().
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

/** Último dia aberto: o fim do último mês, contando o atual. (Dia 0 de um mês é o último do anterior.) */
export function ultimoDiaAberto(hoje, mesesAbertos) {
  const [ano, mes] = hoje.split("-").map(Number);
  return texto(new Date(Date.UTC(ano, mes - 1 + mesesAbertos, 0)));
}

/** 570 vira "09:30". O caminho inverso é validarHora(), em validacao.js. */
export const paraHora = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Dois períodos se cruzam quando cada um começa antes de o outro terminar. Encostados não se cruzam. */
const cruza = (inicioA, fimA, inicioB, fimB) => inicioA < fimB && inicioB < fimA;

/** Todos os inícios de um dia de atendimento, livres ou não, de `passo` em `passo` minutos. */
export function iniciosDoDia(expediente, passo) {
  const inicios = [];
  for (let m = expediente.inicio_min; m <= expediente.ultimo_inicio_min; m += passo) inicios.push(m);
  return inicios;
}

/**
 * Inícios livres (em minutos) de um dia para um serviço com a duração dada.
 * `folgas` e `ocupados` são só os desse dia; `expediente` é o da semana inteira.
 */
export function iniciosLivres({ data, duracao, agora, configuracao, expediente, folgas, ocupados }) {
  if (data < agora.data || data > ultimoDiaAberto(agora.data, configuracao.meses_abertos)) return [];
  const semana = diaDaSemana(data);
  const doDia = expediente.find((e) => e.dia_semana === semana);
  if (!doDia) return [];

  return iniciosDoDia(doDia, configuracao.passo_min).filter((inicio) => {
    const fim = inicio + duracao;
    // Passaria da meia-noite, ou já passou da hora hoje
    if (fim > 1440 || (data === agora.data && inicio <= agora.minutos)) return false;
    if (doDia.almoco_inicio_min !== null && cruza(inicio, fim, doDia.almoco_inicio_min, doDia.almoco_fim_min)) return false;
    if (folgas.some((f) => cruza(inicio, fim, f.inicio_min, f.fim_min))) return false;
    // O intervalo entra dos dois lados: aqui, depois deste serviço; em livre_em_min, depois do outro
    return !ocupados.some((o) => cruza(inicio, fim + configuracao.intervalo_min, o.inicio_min, o.livre_em_min));
  });
}
