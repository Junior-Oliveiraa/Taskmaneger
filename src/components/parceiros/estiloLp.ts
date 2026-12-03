import '@fontsource-variable/outfit';
import '@fontsource-variable/inter';

// Linha visual do Programa de Parceiros (site institucional da Uchôa): preto
// #0A0A0A, cinza-claro #F5F5F5, azul #0056B3 de destaque, cantos retos,
// títulos em Outfit e texto em Inter, rótulos curtos em maiúsculas espaçadas.
// Usada na LP pública, no login e na área do corretor, para que entrar não
// mude o visual da página.

export const PRETO = 'bg-[#0A0A0A]';
export const CINZA = 'bg-[#F5F5F5]';
export const TEXTO = 'text-[#0A0A0A]';
export const APOIO = 'text-[#4B5563]';
export const SUAVE = 'text-[#9CA3AF]';
export const LINHA = 'border-[#E5E7EB]';
export const AZUL = 'text-[#0056B3]';
export const DISPLAY = "font-['Outfit_Variable',ui-sans-serif,sans-serif]";
// `lp-uchoa` marca a raiz das páginas do programa: os ajustes de tema do Orbit
// (index.css) não trocam o preto #0A0A0A nem as linhas brancas aqui dentro,
// então a página fica igual no tema claro e no escuro.
export const FONTE = "lp-uchoa font-['Inter_Variable',ui-sans-serif,sans-serif] antialiased";
export const FOCO = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0056B3] focus-visible:ring-offset-2';

export const BTN = `inline-flex items-center justify-center gap-2.5 text-[12px] tracking-[0.2em] uppercase font-medium transition-colors duration-300 no-underline disabled:opacity-40 disabled:pointer-events-none ${FOCO}`;
export const BTN_AZUL = `${BTN} h-14 px-8 bg-[#0056B3] text-white hover:bg-[#004494]`;
export const BTN_CONTORNO_CLARO = `${BTN} h-14 px-8 border border-white/50 text-white hover:bg-white hover:text-[#0A0A0A]`;
export const BTN_PRETO = `${BTN} h-12 px-6 bg-[#0A0A0A] text-white hover:bg-[#0A0A0A]/80`;
export const BTN_CONTORNO = `${BTN} h-12 px-6 border border-[#0A0A0A] text-[#0A0A0A] hover:bg-[#0A0A0A] hover:text-white`;
export const LINK_SUBLINHADO = `inline-flex items-center gap-2 pb-1 border-b border-[#0A0A0A] text-[12px] tracking-[0.2em] uppercase font-semibold ${TEXTO} hover:text-[#0056B3] hover:border-[#0056B3] transition-colors ${FOCO}`;

export const ROTULO = 'block m-0 mb-1 text-[12px] tracking-[0.2em] uppercase font-semibold text-[#0056B3]';
export const H2 = `m-0 text-balance ${DISPLAY} font-normal text-[36px] @3xl:text-[48px] leading-[1.15] ${TEXTO}`;
export const WRAP = 'max-w-[1400px] mx-auto px-6 @3xl:px-12';
export const SECAO = 'py-14 @3xl:py-20 scroll-mt-4';

/** Caixa branca com borda fina, sem cantos arredondados. */
export const CAIXA = `bg-white border ${LINHA}`;

/** Selo retangular (situação, fase). */
export const SELO = 'inline-flex items-center px-3 py-1 text-[11px] font-bold uppercase tracking-[0.15em] border';

/** Campo de formulário. 16px: abaixo disso o Safari do iPhone dá zoom ao focar. */
export const CAMPO =
  `w-full h-12 bg-white border border-[#D1D5DB] px-4 text-[16px] ${TEXTO} outline-none ` +
  'placeholder:text-[#9CA3AF] focus:border-[#0056B3] transition-colors';
export const ROTULO_CAMPO = `block mb-2 text-[12px] tracking-[0.15em] uppercase font-semibold ${APOIO}`;

export const ERRO = 'm-0 border border-red-200 bg-red-50 px-4 py-3 text-[14px] text-red-700';
export const OK = 'm-0 border border-emerald-200 bg-emerald-50 px-4 py-3 text-[14px] text-emerald-800';
