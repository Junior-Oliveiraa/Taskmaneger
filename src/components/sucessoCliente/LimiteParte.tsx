import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BOTAO, CAIXA } from './kit';

// Isola uma parte do painel lateral: se ela falhar ao renderizar, o resto do
// painel (cabeçalho, abas, botão de fechar) continua funcionando. Troque `chave`
// (ex.: a aba aberta) para o aviso sumir ao mudar de parte.

interface Props { children: ReactNode; nome: string; chave?: string }
interface Estado { erro: Error | null; chave?: string }

export default class LimiteParte extends Component<Props, Estado> {
  declare props: Readonly<Props>;
  state: Estado = { erro: null, chave: this.props.chave };

  static getDerivedStateFromError(erro: Error): Partial<Estado> {
    return { erro };
  }

  static getDerivedStateFromProps(props: Props, estado: Estado): Partial<Estado> | null {
    return props.chave !== estado.chave ? { erro: null, chave: props.chave } : null;
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error(`[Orbit] Falha em "${this.props.nome}":`, erro, info.componentStack);
  }

  render() {
    const { erro } = this.state;
    if (!erro) return this.props.children;
    return (
      <div role="alert" className={`${CAIXA} p-4 flex flex-col gap-2`}>
        <p className="text-body text-zinc-200">Não foi possível mostrar “{this.props.nome}”.</p>
        <p className="text-caption text-zinc-500">O restante do painel continua disponível. Detalhe técnico: {erro.message}</p>
        <button type="button" className={`${BOTAO} self-start`} onClick={() => this.setState({ erro: null })}>
          Tentar de novo
        </button>
      </div>
    );
  }
}
