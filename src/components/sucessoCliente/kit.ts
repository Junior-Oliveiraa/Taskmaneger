// Kit visual do Sucesso do Cliente: o mesmo kit da Gamificação (gamificacao/ui),
// com o botão principal no degradê da aurora (petróleo → verde-água). As demais
// cores de destaque (foco, seleção, caixas de marcar, selos) mudam pela classe
// `.aurora` (src/index.css), então este arquivo só troca o que é degradê.
export * from '../gamificacao/ui';
import { EASE, FOCO } from '../gamificacao/ui';

/** Botão principal: degradê #14789D → #2BC39B, texto branco com leve sombra para ler sobre o verde. */
export const BOTAO_PRIMARIO =
  `inline-flex items-center justify-center gap-1.5 h-8 [@media(pointer:coarse)]:h-10 px-3 rounded-lg botao-aurora ` +
  `text-body font-medium text-white active:scale-[0.98] transition disabled:opacity-50 disabled:pointer-events-none ${EASE} ${FOCO}`;
