'use strict';
/*
 * Termo digital de venda e troca de aparelho · Underline Lab
 * Código único para todas as lojas. Os dados de cada loja vêm de window.LOJA,
 * definido no config.js da pasta da loja (gerado por ferramentas/novo-cliente.ps1
 * a partir de clientes/<slug>/cliente.json). Não colocar dado de loja aqui.
 */

/* ═════════════════════════════ CONFIGURAÇÃO DA LOJA ═════════════════════════════ */

const L = window.LOJA;
if (!L || !L.nome || !L.razaoSocial || !L.cnpj || !L.prefixoCodigo) {
  document.body.innerHTML = '<p style="font:18px sans-serif;padding:24px">Configuração da loja ausente ou incompleta (config.js).</p>';
  throw new Error('window.LOJA ausente ou incompleta');
}
L.logos = L.logos || {};
L.cores = L.cores || {};
L.termo = L.termo || {};
L.pdf = L.pdf || {};

const CONFIG = {
  // URL /exec do receptor no Google Apps Script (ver receptor/README.md).
  // Vazia = modo local: gera o PDF e baixa, sem Drive (só faz sentido na demonstração, com demo.pin).
  RECEPTOR_URL: L.receptorUrl || '',
  // Captcha Cloudflare Turnstile na entrada: chave do site (pública). Vazio = sem captcha.
  TURNSTILE_SITEKEY: L.turnstileSitekey || '',
  CIDADE_TERMO: L.cidadeUf,
  PREFIXO: String(L.prefixoCodigo).toUpperCase(),
  DEMO: !!(L.demo && L.demo.ativo),
  // Termo de teste: abrir com #teste no endereço. Código <PREFIXO>-TEST-XXXX, que o
  // receptor apaga com descartarTermosDeTeste().
  TESTE: location.hash === '#teste',
  PIN_LOCAL: (L.demo && L.demo.ativo && L.demo.pin) ? String(L.demo.pin) : '',
  FUSO: 'America/Sao_Paulo',
  TEMPO_LIMITE_ENVIO_MS: 120000
};

const MSG_SEM_RECEPTOR = CONFIG.DEMO
  ? 'Nesta demonstração não há receptor ligado: histórico, painel e venda a distância funcionam na versão da loja, com o Google Drive.'
  : 'Receptor não configurado.';

/** Escapa texto para HTML e para atributos. */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const attr = esc;

/** Cores da loja: escuro (fundo do topo e botões) e destaque (tons derivados no CSS). */
function aplicarCores() {
  const r = document.documentElement.style;
  if (L.cores.escuro) r.setProperty('--night', L.cores.escuro);
  if (L.cores.destaque) r.setProperty('--acc', L.cores.destaque);
  if (L.cores.textoSobreDestaque) r.setProperty('--acc-texto', L.cores.textoSobreDestaque);
  document.title = `Termo digital · ${L.nome}`;
  const tema = document.querySelector('meta[name="theme-color"]');
  if (tema && L.cores.escuro) tema.content = L.cores.escuro;
}

/* ═════════════════════════════ TELAS ═════════════════════════════ */

function montarTelas() {
  return `
<header class="topo">
  <img src="${attr(L.logos.topo)}" alt="">
  <div class="marca">${esc(L.nome)}<small>Termo digital de venda e troca</small></div>
  <div class="fase" id="indicador-fase" aria-live="polite"></div>
</header>
${CONFIG.TESTE ? '<div class="faixa-demo">Modo teste · os termos saem com código TEST e podem ser descartados no receptor</div>' : ''}
${L.demo && L.demo.ativo ? `<div class="faixa-demo">Demonstração · dados fictícios${CONFIG.PIN_LOCAL && !CONFIG.RECEPTOR_URL ? ` · PIN ${esc(CONFIG.PIN_LOCAL)}` : ''}</div>` : ""}

<main>

  <!-- ═════════ ENTRADA DA LOJA (PIN + captcha) ═════════ -->
  <section class="tela ativa" id="s-entrar">
    <span class="rotulo-secao">Acesso restrito</span>
    <h1>Entrar</h1>
    <p class="sub">Área da ${esc(L.nome)}. Digite o PIN da loja para continuar.</p>
    <div class="cartao" style="max-width:420px">
      <div class="campo"><label for="pin-entrar">PIN da loja</label><input id="pin-entrar" type="password" inputmode="numeric" autocomplete="off" enterkeyhint="go"></div>
      <div id="captcha" style="margin-top:14px;min-height:0"></div>
      <div class="msg-erro" id="erro-entrar"></div>
      <div class="acoes"><button class="btn btn-principal" type="button" id="btn-entrar">Entrar</button></div>
    </div>
  </section>

  <!-- ═════════ INÍCIO ═════════ -->
  <section class="tela" id="s-inicio">
    <span class="rotulo-secao">Balcão</span>
    <h1>Termo de venda e troca</h1>
    <p class="sub">Preencha o aparelho, entregue o tablet ao cliente para conferir e assinar, e o termo vai assinado para o Drive da loja.</p>
    <div id="aviso-receptor" class="aviso oculto">O receptor ainda não está configurado (receptorUrl no cliente.json). O termo pode ser preenchido e o PDF é baixado, mas nada é gravado no Drive.</div>
    <div class="inicio-grade">
      <button class="botao-grande escuro" type="button" id="btn-novo">
        <strong>Novo termo</strong>
        <span>Venda, com ou sem aparelho na troca.</span>
      </button>
      <button class="botao-grande claro" type="button" id="btn-abrir-historico">
        <strong>Histórico</strong>
        <span>Buscar por nome, CPF, IMEI ou código e abrir o PDF.</span>
      </button>
      <button class="botao-grande claro largo" type="button" id="btn-abrir-pendentes">
        <strong>Pendentes a distância</strong>
        <span>Termos enviados por link: veja quem já assinou e finalize com a assinatura da loja.</span>
      </button>
      <button class="botao-grande claro largo" type="button" id="btn-abrir-painel">
        <strong>Painel</strong>
        <span>Números dos termos assinados: total, mês, modelos, pagamento e grade. Exige o PIN.</span>
      </button>
    </div>
  </section>

  <!-- ═════════ 1. APARELHO VENDIDO (III) ═════════ -->
  <section class="tela" id="s-aparelho">
    <span class="rotulo-secao">Seção III</span>
    <h1>Aparelho vendido</h1>
    <p class="sub">Dados do aparelho que o cliente está levando.</p>
    <div class="cartao">
      <div class="grade">
        <div class="campo"><label for="a-marca">Marca</label><input id="a-marca" data-campo="aparelho.marca" value="Apple" autocomplete="off"><div class="msg-erro"></div></div>
        <div class="campo"><label for="a-modelo">Modelo</label><select id="a-modelo" data-campo="aparelho.modelo" data-lista-modelo data-cor="#a-cor" data-arm="#a-arm"></select><div class="msg-erro"></div></div>
        <div class="campo"><label for="a-imei">IMEI</label><input id="a-imei" data-campo="aparelho.imei" autocomplete="off"><div class="msg-erro"></div></div>
        <div class="campo"><label for="a-cor">Cor</label><select id="a-cor" data-campo="aparelho.cor"></select><div class="msg-erro"></div></div>
        <div class="campo"><label for="a-arm">Capacidade de armazenamento</label><select id="a-arm" data-campo="aparelho.armazenamento"></select><div class="msg-erro"></div></div>
        <div class="campo"><label for="a-bateria">Saúde da bateria (%)</label><input id="a-bateria" data-campo="aparelho.bateria" inputmode="numeric" maxlength="3" autocomplete="off"><div class="msg-erro"></div></div>
        <div class="grupo inteiro" data-grupo="aparelho.condicao"><span class="titulo">Condição do aparelho</span><div class="opcoes"></div><div class="msg-erro"></div></div>
        <div class="campo"><label for="a-grade">Estado físico (grade)</label>
          <select id="a-grade" data-campo="aparelho.grade">
            <option value="">Escolha</option><option>A</option><option>B</option><option>C</option><option>D</option><option>E</option>
          </select><div class="msg-erro"></div></div>
        <div class="campo inteiro oculto" id="campo-estado-obs"><label for="a-estado-obs">Observações do estado físico <span class="dica">· obrigatório a partir da grade B</span></label><input id="a-estado-obs" data-campo="aparelho.estadoObs" autocomplete="off" placeholder="Ex.: risco leve na lateral esquerda"><div class="msg-erro"></div></div>
        <div class="grupo" data-grupo="aparelho.funcionamento"><span class="titulo">Funcionamento</span><div class="opcoes"></div><div class="msg-erro"></div></div>
        <div class="grupo" data-grupo="aparelho.bloqueio"><span class="titulo">Bloqueio de Ativação / Buscar iPhone</span><div class="opcoes"></div><div class="msg-erro"></div></div>
        <div class="campo inteiro"><label for="a-testes">Testes realizados</label><input id="a-testes" data-campo="aparelho.testes" autocomplete="off"><div class="msg-erro"></div></div>
        <div class="campo inteiro"><label for="a-obs">Observações <span class="dica">· opcional</span></label><textarea id="a-obs" data-campo="aparelho.observacoes"></textarea></div>
      </div>
    </div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" data-voltar>Cancelar</button>
      <button class="btn btn-principal" type="button" id="btn-aparelho-ok">Continuar</button>
    </div>
  </section>

  <!-- ═════════ 2. TRADE-IN (IV) ═════════ -->
  <section class="tela" id="s-tradein">
    <span class="rotulo-secao">Seção IV</span>
    <h1>Aparelho na troca</h1>
    <p class="sub">O cliente entregou um aparelho usado como parte do pagamento?</p>
    <div class="cartao">
      <div class="grupo" data-grupo="tradein.houve"><div class="opcoes"></div><div class="msg-erro"></div></div>
    </div>

    <div id="bloco-tradein" class="oculto">
      <h2>Aparelho recebido</h2>
      <div class="cartao">
        <div class="grade">
          <div class="campo"><label for="t-modelo">Modelo</label><select id="t-modelo" data-campo="tradein.aparelho.modelo" data-lista-modelo data-cor="#t-cor" data-arm="#t-arm"></select><div class="msg-erro"></div></div>
          <div class="campo"><label for="t-imei">IMEI</label><input id="t-imei" data-campo="tradein.aparelho.imei" autocomplete="off"><div class="msg-erro"></div></div>
          <div class="campo"><label for="t-cor">Cor</label><select id="t-cor" data-campo="tradein.aparelho.cor"></select><div class="msg-erro"></div></div>
          <div class="campo"><label for="t-arm">Armazenamento</label><select id="t-arm" data-campo="tradein.aparelho.armazenamento"></select><div class="msg-erro"></div></div>
        </div>
        <p class="aviso">No PDF, estes dados saem no início das “Observações” do checklist, sem alterar o texto do termo.</p>
      </div>

      <h2>Checklist de vistoria e testes</h2>
      <div class="cartao checklist" id="checklist"></div>
      <div class="cartao">
        <div class="campo"><label for="t-obs">Observações do checklist <span class="dica">· opcional</span></label><textarea id="t-obs" data-campo="tradein.observacoes"></textarea></div>
      </div>

      <h2>Valores</h2>
      <div class="cartao">
        <div class="grade">
          <div class="campo"><label for="t-vtotal">Valor total do aparelho vendido</label><input id="t-vtotal" data-campo="tradein.valorTotal" data-moeda inputmode="numeric" autocomplete="off" placeholder="R$ 0,00"><div class="msg-erro"></div></div>
          <div class="campo"><label for="t-vusado">Valor atribuído ao aparelho do cliente</label><input id="t-vusado" data-campo="tradein.valorUsado" data-moeda inputmode="numeric" autocomplete="off" placeholder="R$ 0,00"><div class="msg-erro"></div></div>
        </div>
        <div class="resumo-valores" id="resumo-tradein"></div>
      </div>

      <h2>Pagamento do saldo</h2>
      <div class="cartao" id="cartao-pagamento-tradein">
        <div class="grupo" data-grupo="tradein.pagamento.forma"><div class="opcoes"></div><div class="msg-erro"></div></div>
        <div class="campo campo-parcelas oculto" style="margin-top:14px;max-width:260px"><label for="t-parcelas">Número de parcelas</label><input id="t-parcelas" data-campo="tradein.pagamento.parcelas" inputmode="numeric" maxlength="2"><div class="msg-erro"></div></div>
      </div>
    </div>

    <div class="acoes">
      <button class="btn btn-sec" type="button" data-voltar>Voltar</button>
      <button class="btn btn-principal" type="button" id="btn-tradein-ok">Continuar</button>
    </div>
  </section>

  <!-- ═════════ 3. PREÇO (V) — só sem trade-in ═════════ -->
  <section class="tela" id="s-preco">
    <span class="rotulo-secao">Seção V</span>
    <h1>Preço e pagamento</h1>
    <p class="sub">Valor integral do aparelho, sem troca.</p>
    <div class="cartao">
      <div class="campo" style="max-width:340px"><label for="p-valor">Valor do aparelho</label><input id="p-valor" data-campo="preco.valor" data-moeda inputmode="numeric" autocomplete="off" placeholder="R$ 0,00"><div class="msg-erro"></div></div>
      <div class="grupo" data-grupo="preco.pagamento.forma" style="margin-top:18px"><span class="titulo">Forma de pagamento</span><div class="opcoes"></div><div class="msg-erro"></div></div>
      <div class="campo campo-parcelas oculto" style="margin-top:14px;max-width:260px"><label for="p-parcelas">Número de parcelas</label><input id="p-parcelas" data-campo="preco.pagamento.parcelas" inputmode="numeric" maxlength="2"><div class="msg-erro"></div></div>
    </div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" data-voltar>Voltar</button>
      <button class="btn btn-principal" type="button" id="btn-preco-ok">Continuar</button>
    </div>
  </section>

  <!-- ═════════ 4. REVISÃO DO VENDEDOR ═════════ -->
  <section class="tela" id="s-revisao">
    <span class="rotulo-secao">Conferência</span>
    <h1>Confira antes de entregar</h1>
    <p class="sub">Depois de entregar ao cliente, os dados do aparelho e dos valores não podem mais ser alterados.</p>
    <div class="termo-leitura" id="termo-revisao"></div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" data-voltar>Corrigir</button>
      <button class="btn btn-sec" type="button" id="btn-enviar-link">Enviar link (a distância)</button>
      <button class="btn btn-ouro" type="button" id="btn-entregar">Entregar o tablet ao cliente</button>
    </div>
  </section>

  <!-- ═════════ 5. PASSAGEM: ENTREGAR AO CLIENTE ═════════ -->
  <section class="tela" id="s-entrega">
    <div class="passagem">
      <div class="icone" aria-hidden="true">📱</div>
      <h1>Entregue o tablet ao cliente</h1>
      <p>Daqui em diante, quem preenche é o cliente. Os dados do aparelho e dos valores estão travados.</p>
      <button class="btn btn-ouro" type="button" id="btn-sou-cliente">Sou o cliente, começar</button>
    </div>
  </section>

  <!-- ═════════ 6. DADOS DO CLIENTE (II) ═════════ -->
  <section class="tela" id="s-cliente">
    <span class="rotulo-secao">Seus dados</span>
    <h1>Olá! Preencha seus dados</h1>
    <p class="sub">Eles entram no termo como COMPRADOR.</p>
    <div class="cartao">
      <div class="grade">
        <div class="campo inteiro"><label for="c-nome">Nome completo</label><input id="c-nome" data-campo="comprador.nome" autocomplete="name" autocapitalize="words"><div class="msg-erro"></div></div>
        <div class="campo"><label for="c-doc">CPF ou CNPJ</label><input id="c-doc" data-campo="comprador.documento" inputmode="text" autocomplete="off" maxlength="18"><div class="msg-erro"></div></div>
        <div class="campo"><label for="c-tel">Telefone com DDD</label><input id="c-tel" type="tel" data-campo="comprador.telefone" autocomplete="tel-national" maxlength="15"><div class="msg-erro"></div></div>
        <div class="campo"><label for="c-cep">CEP</label><input id="c-cep" data-campo="comprador.cep" inputmode="numeric" autocomplete="postal-code" maxlength="9"><div class="msg-erro"></div></div>
        <div class="campo"><label for="c-num">Número</label><input id="c-num" data-campo="comprador.numero" inputmode="text" autocomplete="off"><div class="msg-erro"></div></div>
        <div class="campo inteiro"><label for="c-rua">Rua / avenida</label><input id="c-rua" data-campo="comprador.logradouro" autocomplete="address-line1"><div class="msg-erro"></div></div>
        <div class="campo"><label for="c-compl">Complemento <span class="dica">· opcional</span></label><input id="c-compl" data-campo="comprador.complemento" autocomplete="address-line2"></div>
        <div class="campo"><label for="c-bairro">Bairro</label><input id="c-bairro" data-campo="comprador.bairro" autocomplete="off"><div class="msg-erro"></div></div>
        <div class="campo inteiro"><label for="c-cidade">Cidade/UF</label><input id="c-cidade" data-campo="comprador.cidade" autocomplete="off" placeholder="Ex.: ${attr(L.cidadeUf)}"><div class="msg-erro"></div></div>
        <div class="campo inteiro"><label for="c-email">E-mail <span class="dica">· para receber a sua via do termo</span></label><input id="c-email" type="email" data-campo="comprador.email" autocomplete="email" inputmode="email" autocapitalize="off"><div class="msg-erro"></div></div>
      </div>
    </div>
    <div class="acoes">
      <button class="btn btn-principal" type="button" id="btn-cliente-ok">Continuar para o termo</button>
    </div>
  </section>

  <!-- ═════════ 7. LEITURA E ACEITES ═════════ -->
  <section class="tela" id="s-leitura">
    <span class="rotulo-secao">Leitura</span>
    <h1>Leia o termo completo</h1>
    <p class="sub">Role até o fim. As caixas de concordância liberam quando você chegar ao final.</p>
    <div class="termo-leitura" id="termo-leitura" tabindex="0"></div>
    <p class="aviso-rolar" id="aviso-rolar">Role o termo até o fim ↓</p>
    <div class="aceites">
      <label class="aceite desabilitado"><input type="checkbox" id="aceite-clausulas" disabled><span>Li e concordo com todas as cláusulas deste Termo.</span></label>
      <label class="aceite desabilitado"><input type="checkbox" id="aceite-assinatura" disabled><span>Concordo em assinar este Termo eletronicamente e reconheço esta forma de assinatura como válida.</span></label>
      <label class="aceite desabilitado"><input type="checkbox" id="aceite-lgpd" disabled><span>Autorizo o uso dos meus dados pessoais e da minha imagem (selfie com documento) somente para comprovar esta operação, conforme a LGPD. <a href="privacidade.html" target="_blank" rel="noopener">Aviso de privacidade</a></span></label>
    </div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" data-voltar>Corrigir meus dados</button>
      <button class="btn btn-principal" type="button" id="btn-leitura-ok" disabled>Continuar</button>
    </div>
  </section>

  <!-- ═════════ 8. SELFIE COM DOCUMENTO ═════════ -->
  <section class="tela" id="s-selfie">
    <span class="rotulo-secao">Comprovação</span>
    <h1>Selfie segurando seu documento</h1>
    <p class="sub">RG ou CNH, com a foto do documento virada para a câmera.</p>
    <div class="selfie-area">
      <div class="guia-selfie">
        <svg viewBox="0 0 240 200" aria-hidden="true">
          <circle cx="88" cy="70" r="38" fill="none" class="traco-claro" stroke-width="4"/>
          <path d="M30 190c4-42 28-64 58-64s54 22 58 64" fill="none" class="traco-claro" stroke-width="4"/>
          <rect x="138" y="96" width="86" height="58" rx="8" fill="none" class="traco-destaque" stroke-width="4"/>
          <circle cx="160" cy="120" r="10" fill="none" class="traco-destaque" stroke-width="3"/>
          <path d="M178 114h32M178 126h26M150 142h60" class="traco-destaque" stroke-width="3"/>
        </svg>
        <ol>
          <li>Rosto inteiro e documento aparecendo juntos.</li>
          <li>Documento ao lado do rosto, sem cobrir.</li>
          <li>Lugar com luz, sem reflexo no documento.</li>
        </ol>
      </div>
      <div>
        <label class="previa-selfie" id="previa-selfie" for="input-selfie">Toque para abrir a câmera</label>
        <input class="input-arquivo" type="file" id="input-selfie" accept="image/*" capture="user">
        <div class="msg-erro" id="erro-selfie"></div>
      </div>
    </div>
    <div class="acoes">
      <label class="btn btn-sec" for="input-selfie" id="btn-refazer-selfie">Abrir câmera</label>
      <button class="btn btn-principal" type="button" id="btn-selfie-ok" disabled>Continuar</button>
    </div>
  </section>

  <!-- ═════════ 9. ASSINATURA DO CLIENTE ═════════ -->
  <section class="tela" id="s-assinatura-cliente">
    <span class="rotulo-secao">Assinatura</span>
    <h1>Assine com o dedo</h1>
    <p class="sub">Assine como no seu documento.</p>
    <div class="moldura-assinatura"><canvas id="pad-cliente"></canvas><div class="linha"></div><div class="legenda">COMPRADOR</div></div>
    <div class="msg-erro" id="erro-pad-cliente"></div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" data-limpar="pad-cliente">Limpar</button>
      <button class="btn btn-principal" type="button" id="btn-assinatura-cliente-ok">Assinar o termo</button>
    </div>
  </section>

  <!-- ═════════ 10. PASSAGEM: DEVOLVER AO VENDEDOR ═════════ -->
  <section class="tela" id="s-devolver">
    <div class="passagem">
      <div class="icone" aria-hidden="true">✍️</div>
      <h1>Obrigado! Devolva o tablet ao vendedor</h1>
      <p>Sua assinatura foi registrada. O vendedor assina em seguida e você recebe a sua via em PDF.</p>
      <button class="btn btn-ouro" type="button" id="btn-sou-loja">Sou o vendedor, continuar</button>
    </div>
  </section>

  <!-- ═════════ 11. ASSINATURA DA LOJA ═════════ -->
  <section class="tela" id="s-loja">
    <span class="rotulo-secao">${esc(L.razaoSocial)}</span>
    <h1>Assinatura da loja</h1>
    <p class="sub" id="resumo-loja"></p>
    <div class="moldura-assinatura"><canvas id="pad-loja"></canvas><div class="linha"></div><div class="legenda">${esc(L.razaoSocial.toUpperCase())}</div></div>
    <div class="msg-erro" id="erro-pad-loja"></div>
    <div class="cartao" style="margin-top:16px" id="cartao-pin">
      <div class="campo" style="max-width:320px"><label for="pin-final">PIN da loja</label><input id="pin-final" type="password" inputmode="numeric" autocomplete="off"><div class="msg-erro" id="erro-pin-final"></div></div>
    </div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" data-limpar="pad-loja">Limpar</button>
      <button class="btn btn-ouro" type="button" id="btn-finalizar">Finalizar e gerar PDF</button>
    </div>
  </section>

  <!-- ═════════ 12. FINAL ═════════ -->
  <section class="tela" id="s-final">
    <span class="rotulo-secao">Termo assinado</span>
    <div class="codigo-grande" id="final-codigo"></div>
    <p class="sub" id="final-resumo"></p>
    <div class="status andamento" id="st-pdf"><span class="ponto"></span><div><b>PDF</b><div class="msg">Gerando…</div></div></div>
    <div class="status" id="st-drive"><span class="ponto"></span><div><b>Drive da loja</b><div class="msg">Aguardando…</div></div></div>
    <div class="status oculto" id="st-email"><span class="ponto"></span><div><b>E-mail do cliente</b><div class="msg">Aguardando…</div></div></div>
    <div class="acoes">
      <button class="btn btn-whats" type="button" id="btn-enviar-cliente" disabled>Enviar ao cliente</button>
      <button class="btn btn-sec oculto" type="button" id="btn-baixar-contingencia">Baixar PDF (o Drive falhou)</button>
    </div>
    <div class="acoes">
      <button class="btn btn-sec oculto" type="button" id="btn-reenviar-drive">Tentar gravar no Drive de novo</button>
      <button class="btn btn-principal" type="button" id="btn-novo-termo">Novo termo</button>
    </div>
    <p class="hash" id="final-hash"></p>
  </section>

  <!-- ═════════ PAINEL ═════════ -->
  <section class="tela" id="s-painel">
    <span class="rotulo-secao">Painel</span>
    <h1>Termos assinados</h1>
    <p class="sub" id="painel-atualizado">Números e tabela calculados na hora a partir do Histórico de Termos.</p>
    <div class="cartao" id="painel-pin">
      <div class="campo" style="max-width:320px"><label for="pin-painel">PIN da loja</label><input id="pin-painel" type="password" inputmode="numeric" autocomplete="off" enterkeyhint="go"></div>
      <div class="msg-erro" id="erro-painel"></div>
      <div class="acoes"><button class="btn btn-principal" type="button" id="btn-carregar-painel">Abrir painel</button></div>
    </div>
    <div id="painel-conteudo" class="oculto">
      <div class="tiles" id="painel-tiles"></div>
      <div class="cartao grafico" style="margin-top:16px">
        <h3>Termos por mês · últimos 12 meses</h3>
        <div class="colunas" id="painel-meses" role="img"></div>
        <div class="rotulos-meses" id="painel-meses-rotulos"></div>
      </div>
      <div class="grade-graficos">
        <div class="cartao grafico"><h3>Modelos mais vendidos</h3><div class="barras" id="painel-modelos"></div></div>
        <div class="cartao grafico"><h3>Forma de pagamento</h3><div class="barras" id="painel-pagamentos"></div></div>
        <div class="cartao grafico"><h3>Estado físico (grade)</h3><div class="barras" id="painel-grades"></div></div>
      </div>
      <div class="cartao" style="margin-top:16px">
        <div class="tabela-termos-topo">
          <h3>Todos os termos</h3>
          <input id="filtro-tabela" type="search" placeholder="Filtrar por nome, CPF, IMEI, código…" autocomplete="off" aria-label="Filtrar a tabela">
        </div>
        <div class="rolagem-tabela"><table class="termos"><thead><tr>
          <th>Status</th><th>Data</th><th>Código</th><th>Comprador</th><th>CPF/CNPJ</th><th>Telefone</th><th>Modelo vendido</th><th>IMEI</th><th>Grade</th>
          <th>Troca</th><th>Modelo recebido</th><th>IMEI recebido</th><th class="num">Valor</th><th class="num">Usado</th><th class="num">Saldo/pago</th>
          <th>Pagamento</th><th>E-mail</th><th>E-mail enviado</th><th>PDF</th>
        </tr></thead><tbody id="tabela-termos"></tbody></table></div>
        <div class="tabela-rodape" id="tabela-rodape"></div>
      </div>
      <div class="acoes"><button class="btn btn-sec" type="button" id="btn-atualizar-painel">Atualizar</button></div>
    </div>
    <div class="acoes"><button class="btn btn-sec" type="button" id="btn-painel-voltar">Voltar ao início</button></div>
  </section>

  <!-- ═════════ A DISTÂNCIA: GERAR LINK (loja) ═════════ -->
  <section class="tela" id="s-link">
    <span class="rotulo-secao">Venda a distância</span>
    <h1>Enviar link ao cliente</h1>
    <p class="sub">O cliente confere, preenche os dados, tira a selfie e assina no próprio celular. Depois o termo aparece em <b>Pendentes</b> para você assinar e finalizar. O link é de uso único e vale por 72 horas.</p>
    <div class="cartao" id="link-pin">
      <div class="campo" style="max-width:320px"><label for="pin-link">PIN da loja</label><input id="pin-link" type="password" inputmode="numeric" autocomplete="off" enterkeyhint="go"></div>
      <div class="msg-erro" id="erro-link"></div>
      <div class="acoes"><button class="btn btn-sec" type="button" data-voltar>Voltar</button><button class="btn btn-ouro" type="button" id="btn-gerar-link">Gerar link</button></div>
    </div>
    <div class="cartao oculto" id="link-pronto">
      <p style="margin:0 0 8px"><b>Link gerado.</b> Válido até <span id="link-expira"></span>.</p>
      <input id="link-url" type="text" readonly aria-label="Link para o cliente">
      <div class="acoes">
        <button class="btn btn-whats" type="button" id="btn-link-whats">Enviar pelo WhatsApp</button>
        <button class="btn btn-sec" type="button" id="btn-link-copiar">Copiar link</button>
      </div>
      <p class="aviso">O link não fica salvo neste aparelho. Envie agora; se perder, cancele em Pendentes e gere outro.</p>
      <div class="acoes"><button class="btn btn-principal" type="button" id="btn-link-fim">Voltar ao início</button></div>
    </div>
  </section>

  <!-- ═════════ A DISTÂNCIA: CLIENTE ENVIANDO ═════════ -->
  <section class="tela" id="s-remoto-fim">
    <div class="passagem">
      <div class="icone" aria-hidden="true">✍️</div>
      <h1 id="remoto-fim-titulo">Enviando sua assinatura…</h1>
      <p id="remoto-fim-texto">Não feche esta página.</p>
      <button class="btn btn-ouro oculto" type="button" id="btn-remoto-reenviar">Tentar de novo</button>
    </div>
  </section>

  <!-- ═════════ A DISTÂNCIA: LINK INVÁLIDO ═════════ -->
  <section class="tela" id="s-link-erro">
    <div class="passagem">
      <div class="icone" aria-hidden="true">🔗</div>
      <h1>Não foi possível abrir o termo</h1>
      <p id="link-erro-texto"></p>
    </div>
  </section>

  <!-- ═════════ PENDENTES (loja) ═════════ -->
  <section class="tela" id="s-pendentes">
    <span class="rotulo-secao">Venda a distância</span>
    <h1>Pendentes</h1>
    <p class="sub">Termos enviados por link. Quando o cliente assinar, confira e assine pela loja para finalizar.</p>
    <div class="cartao" id="pend-pin">
      <div class="campo" style="max-width:320px"><label for="pin-pend">PIN da loja</label><input id="pin-pend" type="password" inputmode="numeric" autocomplete="off" enterkeyhint="go"></div>
      <div class="msg-erro" id="erro-pin-pend"></div>
      <div class="acoes"><button class="btn btn-principal" type="button" id="btn-entrar-pend">Entrar</button></div>
    </div>
    <div class="cartao oculto" id="pend-lista"></div>
    <div class="msg-erro" id="erro-pend"></div>
    <div class="acoes"><button class="btn btn-sec" type="button" id="btn-pend-atualizar">Atualizar</button><button class="btn btn-sec" type="button" id="btn-pend-voltar">Voltar ao início</button></div>
  </section>

  <!-- ═════════ PENDENTE: CONFERIR ANTES DE ASSINAR (loja) ═════════ -->
  <section class="tela" id="s-pend-conferir">
    <span class="rotulo-secao">Venda a distância</span>
    <h1>Confira o termo assinado pelo cliente</h1>
    <p class="sub" id="pend-resumo"></p>
    <div class="selfie-area" style="margin-bottom:16px">
      <div class="previa-selfie com-foto" id="pend-selfie" role="img" aria-label="Selfie do cliente com documento" style="max-width:280px;width:100%;justify-self:center"></div>
      <div class="cartao"><b>Assinatura do comprador</b><img id="pend-assinatura" alt="Assinatura do comprador" style="display:block;width:100%;margin-top:12px"></div>
    </div>
    <div class="termo-leitura" id="termo-pendente"></div>
    <div class="acoes">
      <button class="btn btn-sec" type="button" id="btn-pend-cancelar">Cancelar este termo</button>
      <button class="btn btn-ouro" type="button" id="btn-pend-assinar">Assinar pela loja</button>
    </div>
  </section>

  <!-- ═════════ HISTÓRICO ═════════ -->
  <section class="tela" id="s-historico">
    <span class="rotulo-secao">Histórico</span>
    <h1>Termos assinados</h1>
    <p class="sub">Os PDFs abrem no Drive da loja e só aparecem para quem tem acesso à pasta da loja no Google Drive.</p>
    <!-- Etapa 1: PIN (cartão próprio) -->
    <div class="cartao" id="hist-pin">
      <div class="campo" style="max-width:320px"><label for="pin-hist">PIN da loja</label><input id="pin-hist" type="password" inputmode="numeric" autocomplete="off" enterkeyhint="go"></div>
      <div class="msg-erro" id="erro-pin-hist"></div>
      <div class="acoes"><button class="btn btn-principal" type="button" id="btn-entrar-hist">Entrar</button></div>
    </div>
    <!-- Etapa 2: busca (só depois do PIN conferido) -->
    <div class="cartao oculto" id="hist-busca">
      <div class="campo"><label for="busca-hist">Nome, CPF, IMEI ou código</label><input id="busca-hist" type="search" autocomplete="off" enterkeyhint="search"></div>
      <div class="msg-erro" id="erro-hist"></div>
      <div class="acoes"><button class="btn btn-principal" type="button" id="btn-buscar">Buscar</button></div>
    </div>
    <div class="cartao oculto" id="resultados-hist"></div>
    <div class="acoes"><button class="btn btn-sec" type="button" id="btn-hist-voltar">Voltar ao início</button></div>
  </section>

</main>

`;
}

aplicarCores();
document.body.insertAdjacentHTML('afterbegin', montarTelas());


/* ═════════════════════════════ ESTADO (só em memória) ═════════════════════════════ */

let estado = null;
let pinSessao = '';        // sessão da loja (devolvida pelo receptor ao entrar com o PIN), só na memória desta página
let imagens = null;        // timbrados carregados para o PDF
const pads = {};

function novoEstado() {
  return {
    codigo: gerarCodigo(),
    travado: false,         // true depois de "Entregar ao cliente"
    eventos: [],
    dados: {
      aparelho: {}, tradein: { houve: null, aparelho: {}, checklist: {}, pagamento: {} },
      preco: { pagamento: {} }, comprador: {}
    },
    selfie: null,           // { dataUrl, bytes, sha256 }
    assinaturas: { cliente: null, loja: null },
    inicioLeitura: 0,
    pdf: null,              // { blob, nome, hashConteudo, assinadoEm }
    resultadoDrive: null
  };
}

/* ═════════════════════════════ UTILITÁRIOS ═════════════════════════════ */

const $ = (sel, raiz = document) => raiz.querySelector(sel);
const $$ = (sel, raiz = document) => Array.from(raiz.querySelectorAll(sel));
const soDigitos = (s) => String(s || '').replace(/\D/g, '');
const limpar = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

function gerarCodigo() {
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const v = crypto.getRandomValues(new Uint8Array(8));
  const c = Array.from(v, (b) => alfabeto[b % alfabeto.length]).join('');
  if (CONFIG.TESTE) return `${CONFIG.PREFIXO}-TEST-${c.slice(4)}`;
  return `${CONFIG.PREFIXO}-${c.slice(0, 4)}-${c.slice(4)}`;
}

function partesBrasilia(d = new Date()) {
  const p = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: CONFIG.FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(d).forEach((x) => { p[x.type] = x.value; });
  return p;
}
// Brasil sem horário de verão desde 2019: Brasília é sempre -03:00
const isoBrasilia = (d = new Date()) => { const p = partesBrasilia(d); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}-03:00`; };
const dataHoraBrasilia = (d = new Date()) => { const p = partesBrasilia(d); return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}:${p.second}`; };
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function registrarEvento(evento, detalhes = '') {
  estado.eventos.push({ evento, quando: isoBrasilia(), detalhes });
}

async function sha256Hex(entrada) {
  const bytes = typeof entrada === 'string' ? new TextEncoder().encode(entrada) : entrada;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

function blobParaDataUrl(blob) {
  return new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = falha; r.readAsDataURL(blob); });
}
function dataUrlParaBytes(dataUrl) {
  const bin = atob(dataUrl.split(',')[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ── Validações ── */

function validarCPF(v) {
  const d = soDigitos(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(d[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(d[t])) return false;
  }
  return true;
}
// Aceita o CNPJ numérico e o alfanumérico (Receita Federal, a partir de julho de 2026)
function validarCNPJ(v) {
  const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{12}\d{2}$/.test(c) || /^(.)\1{13}$/.test(c)) return false;
  const val = (ch) => ch.charCodeAt(0) - 48;
  const dv = (base) => {
    let peso = 2, s = 0;
    for (let i = base.length - 1; i >= 0; i--) { s += val(base[i]) * peso; peso = peso === 9 ? 2 : peso + 1; }
    const r = s % 11; return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12)), d2 = dv(c.slice(0, 12) + d1);
  return c.slice(12) === `${d1}${d2}`;
}
function validarIMEI(v) {
  const d = soDigitos(v);
  if (d.length !== 15) return false;
  let s = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(d[i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    s += n;
  }
  return s % 10 === 0;
}

/* ── Máscaras ── */

function mascaraDocumento(v) {
  const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 14);
  if (c.length <= 11 && /^\d*$/.test(c)) {
    return c.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  return c.replace(/^(\w{2})(\w)/, '$1.$2').replace(/^(\w{2})\.(\w{3})(\w)/, '$1.$2.$3')
    .replace(/^(\w{2})\.(\w{3})\.(\w{3})(\w)/, '$1.$2.$3/$4').replace(/\/(\w{4})(\d{1,2})$/, '/$1-$2');
}
function mascaraTelefone(v) {
  const d = soDigitos(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
const mascaraCEP = (v) => soDigitos(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');

/* ── Dinheiro (em centavos, sem erro de ponto flutuante) ── */

const fmtReais = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const centavosDe = (texto) => { const d = soDigitos(texto); return d ? Number(d) : null; };
const formatarCentavos = (c) => (c == null ? '' : 'R$ ' + fmtReais.format(c / 100));
const reaisDeCentavos = (c) => (c == null ? null : c / 100);
const centavosDeReais = (r) => (r == null || r === '' ? null : Math.round(Number(r) * 100));

/* ── Número por extenso ── */

const UNID = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function unidade(n, fem) {
  if (fem && n === 1) return 'uma';
  if (fem && n === 2) return 'duas';
  return UNID[n];
}
function ate999(n, fem) {
  if (n === 100) return 'cem';
  const partes = [];
  const c = Math.floor(n / 100), r = n % 100;
  if (c) partes.push(fem && c > 1 ? CENTENAS[c].replace(/os$/, 'as') : CENTENAS[c]);
  if (r) {
    if (r < 20) partes.push(unidade(r, fem));
    else { const d = Math.floor(r / 10), u = r % 10; partes.push(u ? `${DEZENAS[d]} e ${unidade(u, fem)}` : DEZENAS[d]); }
  }
  return partes.join(' e ');
}
function inteiroPorExtenso(n, fem = false) {
  if (n === 0) return 'zero';
  const escalas = [[1e9, 'bilhão', 'bilhões'], [1e6, 'milhão', 'milhões'], [1e3, 'mil', 'mil']];
  const partes = [];
  let resto = n;
  for (const [esc, sing, plur] of escalas) {
    const q = Math.floor(resto / esc);
    if (!q) continue;
    resto %= esc;
    const txt = esc === 1e3 ? (q === 1 ? 'mil' : `${ate999(q, fem)} mil`) : `${ate999(q, false)} ${q === 1 ? sing : plur}`;
    partes.push({ txt, q });
  }
  if (resto) partes.push({ txt: ate999(resto, fem), q: resto });
  // "três mil, quatrocentos e cinquenta" / "três mil e quatrocentos" / "três mil e cinquenta"
  return partes.reduce((acc, p, i) => {
    if (i === 0) return p.txt;
    const junta = p.q < 100 || p.q % 100 === 0 ? ' e ' : ', ';
    return acc + junta + p.txt;
  }, '');
}
function reaisPorExtenso(centavos) {
  const reais = Math.floor(centavos / 100), cent = centavos % 100;
  const partes = [];
  if (reais > 0) {
    const de = reais % 1e6 === 0 ? ' de' : '';
    partes.push(`${inteiroPorExtenso(reais)}${de} ${reais === 1 ? 'real' : 'reais'}`);
  }
  if (cent > 0) partes.push(`${inteiroPorExtenso(cent)} ${cent === 1 ? 'centavo' : 'centavos'}`);
  return partes.length ? partes.join(' e ') : 'zero real';
}

/* ═════════════════════════════ TEXTO DO TERMO (fonte única) ═════════════════════════════
 * Texto-base redigido por advogada para o primeiro cliente (ver README, "Texto jurídico").
 * Por loja, mudam só: a qualificação do VENDEDOR, a cidade, o prazo de garantia
 * (termo.garantiaDias) e o valor da hora técnica (termo.valorHoraTecnica).
 * Qualquer outra mudança no texto precisa de revisão jurídica.
 *
 * O termo vira uma lista de blocos com "runs" (trechos com estilo), usada tanto
 * pela leitura na tela quanto pelo PDF.
 */

const T = (t, o = {}) => ({ t, ...o });
const B = (t) => T(t, { b: true });
const campo = (valor, n = 20) => (limpar(valor) ? T(limpar(valor), { campo: true }) : T('_'.repeat(n)));
const opc = (marcado, rotulo) => T(`(${marcado ? 'X' : ' '}) ${rotulo}`, marcado ? { marcado: true } : {});
const ESP = T('    ');

const ROTULOS = {
  condicao: { novo: 'Novo', seminovo: 'Seminovo', recondicionado: 'Recondicionado' },
  funcionamento: { testado: 'Testado e aprovado', nao_testado: 'Não testado' },
  bloqueio: { desativado: 'Desativado', nao_se_aplica: 'Não se aplica' },
  houve: { nao: 'Não houve aparelho na troca', sim: 'Houve aparelho na troca' },
  forma: { pix: 'PIX', credito_vista: 'Cartão de crédito à vista', credito_parcelado: 'Cartão de crédito parcelado' }
};

const CHECKLIST = [
  { k: 'tela', rot: 'Tela', op: ['Aprovada', 'Reprovada'] },
  { k: 'bateria', rot: 'Bateria', op: ['Aprovada', 'Reprovada'] },
  { k: 'sinal', rot: 'Sinal/Operadora', op: ['Aprovado', 'Reprovado'] },
  { k: 'wifi', rot: 'Wi-Fi', op: ['Aprovado', 'Reprovado'] },
  { k: 'bluetooth', rot: 'Bluetooth', op: ['Aprovado', 'Reprovado'] },
  { k: 'cameras_traseiras', rot: 'Câmeras traseiras', op: ['Aprovadas', 'Reprovadas'] },
  { k: 'camera_frontal', rot: 'Câmera frontal', op: ['Aprovada', 'Reprovada'] },
  { k: 'microfones', rot: 'Microfones', op: ['Aprovados', 'Reprovados'] },
  { k: 'botoes', rot: 'Botões', op: ['Aprovados', 'Reprovados'] },
  { k: 'entrada', rot: 'Entrada de carregamento', op: ['Aprovada', 'Reprovada'] },
  { k: 'inducao', rot: 'Carregamento por indução', op: ['Sim', 'Não', 'Não se aplica'] },
  { k: 'aberto', rot: 'Aparelho já aberto', op: ['Sim', 'Não'], extra: { rot: 'Observação', obrigatorioSe: null, n: 26 } },
  { k: 'caixa', rot: 'Caixa original', op: ['Sim', 'Não'] },
  { k: 'nota', rot: 'Nota fiscal', op: ['Sim', 'Não'] },
  { k: 'restricao', rot: 'Restrição de operadora', op: ['Sim', 'Não'] },
  { k: 'defeitos', rot: 'Defeitos aparentes', op: ['Sim', 'Não'], extra: { rot: 'Quais', obrigatorioSe: 'Sim', n: 30 } },
  { k: 'manutencoes', rot: 'Manutenções anteriores', op: ['Não', 'Sim'], extra: { rot: 'Quais', obrigatorioSe: 'Sim', n: 26 } }
];

function linhaPagamento(pg, ativo) {
  const forma = ativo ? pg && pg.forma : null;
  const n = ativo && forma === 'credito_parcelado' ? Number(pg.parcelas) : null;
  return [
    [opc(forma === 'pix', 'PIX')],
    [opc(forma === 'credito_vista', 'Cartão de crédito à vista')],
    [opc(forma === 'credito_parcelado', 'Cartão de crédito parcelado em '), campo(n ? String(n) : '', 5), T(' ('), campo(n ? inteiroPorExtenso(n, true) : '', 10), T(') parcelas.')]
  ];
}

function linhaValor(centavos) {
  return [T('R$ '), campo(centavos != null ? fmtReais.format(centavos / 100) : '', 20), T(' ('), campo(centavos != null ? reaisPorExtenso(centavos) : '', 40), T(').')];
}

function montarTermo(est, opcoes = {}) {
  const d = est.dados;
  const a = d.aparelho, c = d.comprador, ti = d.tradein, pr = d.preco;
  const houve = ti.houve === true;
  const semTroca = ti.houve === false;
  const tel = soDigitos(c.telefone);
  const blocos = [];
  const GARANTIA_DIAS = Number(L.termo.garantiaDias) || 30;
  const cHora = Math.round((Number(L.termo.valorHoraTecnica) || 150) * 100);
  const HORA_TECNICA = `R$ ${fmtReais.format(cHora / 100)} (${reaisPorExtenso(cHora)})`;
  const sec = (num, runs) => blocos.push({ tipo: 'secao', num, runs: typeof runs === 'string' ? [T(runs)] : runs });
  const par = (runs, extra = {}) => blocos.push({ tipo: 'par', runs: typeof runs === 'string' ? [T(runs)] : runs, ...extra });
  const linhas = (itens) => blocos.push({ tipo: 'linhas', itens });

  blocos.push({ tipo: 'titulo', linhas: ['TERMO DE DECLARAÇÕES, VISTORIA, ENTREGA, RECEBIMENTO,', 'TRANSFERÊNCIA DE DADOS E GARANTIA DE APARELHO TELEFÔNICO'] });

  sec('I.', 'DO OBJETO E DAS DECLARAÇÕES');
  par('O presente Termo tem por objeto a compra e venda do aparelho telefônico identificado neste documento. As partes, VENDEDOR e COMPRADOR, declaram ser civilmente capazes e estar cientes e de acordo com suas condições, nos termos dos arts. 104, 421, 421-A e 422 do Código Civil.');

  sec('II.', 'DAS PARTES');
  par([B('VENDEDOR:'), T(` ${L.razaoSocial}, CNPJ nº ${L.cnpj}, com endereço comercial à ${L.endereco}, telefone ${L.telefone}.`)]);
  par([
    B('COMPRADOR:'), T(' '), campo(c.nome, 30), T(', CPF/CNPJ nº '), campo(c.documento, 20),
    T(', residente e domiciliado(a) à '), campo(enderecoCompleto(c), 48), T(', CEP '), campo(c.cep, 14),
    T(', telefone ('), campo(tel ? tel.slice(0, 2) : '', 2), T(')'), campo(tel ? mascaraTelefone(tel).replace(/^\(\d{2}\)\s*/, '') : '', 21), T('.')
  ]);

  sec('III.', 'DA IDENTIFICAÇÃO E ESPECIFICAÇÃO DO APARELHO ADQUIRIDO DO VENDEDOR');
  linhas([
    [T('Marca: '), campo(a.marca, 45)],
    [T('Modelo: '), campo(a.modelo, 44)],
    [T('IMEI '), campo(a.imei, 46)],
    [T('Cor: '), campo(a.cor, 47)],
    [T('Capacidade de Armazenamento: '), campo(a.armazenamento, 24)],
    [T('Saúde da Bateria: '), campo(a.bateria, 18), T(' %')],
    [T('Condição do Aparelho: '), opc(a.condicao === 'novo', 'Novo'), ESP, opc(a.condicao === 'seminovo', 'Seminovo'), ESP, opc(a.condicao === 'recondicionado', 'Recondicionado')],
    [T('Estado Físico/Avarias: '), campo(estadoFisico(a), 33)],
    [T('Funcionamento: '), opc(a.funcionamento === 'testado', 'Testado e aprovado'), ESP, opc(a.funcionamento === 'nao_testado', 'Não testado')],
    [T('Testes Realizados: '), campo(a.testes, 38)],
    [T('Bloqueio de Ativação/Buscar iPhone: '), opc(a.bloqueio === 'desativado', 'Desativado'), ESP, opc(a.bloqueio === 'nao_se_aplica', 'Não se aplica')]
  ]);
  par([T('Observações:'), limpar(a.observacoes) ? T(' ') : T(''), campo(a.observacoes, 66)]);

  sec('IV.', [T('DO APARELHO RECEBIDO COMO PARTE DO PAGAMENTO '), T('(TRADE – IN)', { u: true }), T('; E CHECKLIST DE VISTORIA E TESTES')]);
  linhas([
    [opc(semTroca, 'Não houve entrega de aparelho usado como parte do pagamento.')],
    [opc(houve, 'Houve entrega de aparelho do COMPRADOR usado como parte do pagamento.')]
  ]);
  par([T('Caso seja assinalada a primeira opção, este tópico não se aplicará à operação e deverá ser desconsiderado.', { i: true })]);
  par('Na hipótese de o COMPRADOR entregar aparelho usado como parte do pagamento, o VENDEDOR realizará sua avaliação, sendo o respectivo valor previamente acordado entre as partes e abatido do preço da compra.');
  const cUsado = houve ? centavosDeReais(ti.valorUsado) : null;
  const cTotal = houve ? centavosDeReais(ti.valorTotal) : null;
  const cSaldo = houve ? centavosDeReais(ti.saldo) : null;
  linhas([[T('Valor atribuído ao aparelho do COMPRADOR, entregue como parte do pagamento:')], linhaValor(cUsado)]);
  linhas([[T('Valor total do aparelho adquirido do VENDEDOR:')], linhaValor(cTotal)]);
  linhas([[T('Saldo remanescente a pagar pelo COMPRADOR:')], linhaValor(cSaldo)]);
  linhas([[T('Forma de pagamento do saldo remanescente:')], ...linhaPagamento(ti.pagamento, houve)]);
  par('O VENDEDOR declara que, na data da entrega, foram verificados os seguintes itens:');
  linhas(CHECKLIST.map((it) => {
    const val = houve ? ti.checklist[it.k] : null;
    const runs = [T(`${it.rot}: `)];
    it.op.forEach((o, i) => { if (i) runs.push(ESP); runs.push(opc(val === o, o)); });
    if (it.extra) { runs.push(ESP, T(`${it.extra.rot}: `), campo(houve ? ti.checklist[it.k + '_extra'] : '', it.extra.n)); }
    return runs;
  }));
  par([T('Observações:'), T(' '), campo(houve ? observacoesTradein(ti) : '', 66)]);

  sec('V.', 'DO PREÇO, DA FORMA DE PAGAMENTO E DA QUITAÇÃO');
  const cPreco = semTroca ? centavosDeReais(pr.valor) : null;
  par([
    T('Na hipótese de não haver entrega de aparelho usado como parte do pagamento, o COMPRADOR pagará ao VENDEDOR o valor integral do aparelho telefônico identificado neste Termo de R$ '),
    campo(cPreco != null ? fmtReais.format(cPreco / 100) : '', 20),
    T(', conforme livremente ajustado entre as partes, mediante a seguinte forma de pagamento:')
  ]);
  linhas(linhaPagamento(pr.pagamento, semTroca));
  par('Eventuais encargos, juros ou acréscimos decorrentes do parcelamento serão previamente informados e aceitos pelo COMPRADOR.');

  sec('VI.', 'DAS DECLARAÇÕES DO COMPRADOR');
  par('O COMPRADOR declara ter vistoriado e testado o aparelho, estando ciente e de acordo com suas condições, características e acessórios, assumindo a responsabilidade por suas contas, senhas, Apple ID, iCloud, eSIM e demais configurações.');

  sec('VII.', 'DO TERMO DE VISTORIA');
  par('O COMPRADOR declara ter tido oportunidade de vistoriar e testar o aparelho antes da aquisição, conferindo seu estado estético, funcionamento, tela, câmeras, áudio, microfones, Face ID ou Touch ID, bateria, conectividade, botões, carregamento, IMEI, número de série, capacidade de armazenamento e acessórios, estando ciente e de acordo com as condições verificadas.');

  sec('VIII.', 'DA GARANTIA');
  par(`O COMPRADOR declara estar ciente de que, constatado defeito abrangido pela garantia, o VENDEDOR terá o prazo de até ${GARANTIA_DIAS} (${inteiroPorExtenso(GARANTIA_DIAS)}) dias corridos, contado da efetiva entrega do aparelho para análise técnica, para sanar o vício, nos termos do art. 18, §1º, da Lei nº 8.078/1990.`);
  par('A garantia fica condicionada à integridade e à permanência do selo de identificação afixado no aparelho, localizado próximo à entrada de carregamento, sendo sua remoção, violação, adulteração ou ausência motivo para o não reconhecimento da garantia, ressalvadas as hipóteses legalmente aplicáveis.');

  sec('IX.', 'DA RESPONSABILIDADE PELO BACKUP, TRANSFERÊNCIA DE DADOS E EXCLUSÃO DE INFORMAÇÕES PESSOAIS');
  par(`O COMPRADOR é responsável pelo backup, transferência e exclusão de seus dados, bem como pela remoção de contas e bloqueios, devendo entregar o aparelho restaurado. O VENDEDOR não responde por perda ou recuperação de dados, salvo contratação expressa. Serviços adicionais serão cobrados em ${HORA_TECNICA} por hora técnica, mediante prévia aprovação.`);
  par('O COMPRADOR declara ser legítimo proprietário do aparelho, de origem lícita e livre de contas, bloqueios ou quaisquer restrições que impeçam sua utilização ou comercialização, responsabilizando-se integralmente por eventuais irregularidades ou ilícitos relacionados à sua origem, procedência ou trajetória anteriores à entrega.');

  sec('X.', 'DA RELAÇÃO DE ACESSÓRIOS ENTREGUES');
  par('O COMPRADOR declara estar ciente de que os acessórios fornecidos pelo VENDEDOR, como capa, película, cabo ou carregador, são brindes, oferecidos por mera cortesia, sem acréscimo ao preço e sem garantia ou direito a substituição, reparo, abatimento, devolução ou indenização.');

  sec('XI.', 'DO APPLE ID, ICLOUD E DEMAIS CONTAS DIGITAIS');
  par('Compete exclusivamente ao COMPRADOR administrar suas contas, senhas, códigos e demais credenciais de acesso ao aparelho. Após a entrega, o VENDEDOR não terá acesso a tais informações nem responderá por bloqueios, perdas de acesso ou exigências de segurança decorrentes de serviços da Apple, Google ou terceiros.');
  par(`Em caso de necessidade de suporte técnico para remoção ou desbloqueio de conta iCloud, será cobrado o valor de ${HORA_TECNICA} por hora técnica, salvo se o próprio COMPRADOR realizar o procedimento.`);

  sec('XII.', 'DO eSIM E DA OPERADORA TELEFÔNICA');
  par('A ativação, transferência ou configuração de linhas, eSIM ou chip dependerá da operadora escolhida pelo COMPRADOR, não respondendo o VENDEDOR por falhas de sinal, cobertura, compatibilidade, exigências cadastrais ou serviços de telecomunicações.');

  sec('XIII.', 'DA GARANTIA DO FABRICANTE');
  par('Quando o aparelho, lacrado ou deslacrado, estiver coberto pela garantia do fabricante, caberá exclusivamente ao COMPRADOR acioná-la diretamente junto à Apple ou fabricante responsável.');

  sec('XIV.', 'DAS HIPÓTESES DE EXCLUSÃO DA GARANTIA');
  par('A garantia contratual não cobre danos decorrentes de mau uso, quedas, impactos, líquidos, umidade, calor excessivo, acessórios incompatíveis, oscilações de energia, reparos ou intervenções não autorizadas, modificações, acidentes ou negligência.');
  par('Recomenda-se a utilização do aparelho em temperatura ambiente entre 0°C e 35°C, conforme orientação do fabricante, podendo temperaturas fora dessa faixa comprometer seu funcionamento e a integridade da bateria.');

  sec('XV.', 'DA ABRANGÊNCIA TERRITORIAL, ENVIO DO APARELHO E ATENDIMENTO EM GARANTIA');
  par('A garantia contratual concedida pelo VENDEDOR é válida exclusivamente em território nacional e será prestada mediante entrega ou envio do aparelho ao VENDEDOR, para análise técnica e, se cabível, realização do reparo.');
  par('Caso o COMPRADOR esteja localizado em estado diverso do estabelecimento do VENDEDOR, será de sua responsabilidade providenciar o envio do aparelho ao endereço indicado, não abrangendo a garantia atendimento presencial, coleta, assistência técnica local ou deslocamento do VENDEDOR.');
  par('O atendimento em garantia terá início somente após o efetivo recebimento do aparelho pelo VENDEDOR.');

  sec('XVI.', 'DA CIÊNCIA E CONCORDÂNCIA');
  par('As partes declaram ter conferido as informações e condições acima, estando de acordo com o conteúdo deste Termo e cientes de seus direitos e obrigações.');
  par('Por estarem de acordo, firmam o presente Termo para todos os fins de direito.');

  // Data: "Cidade/UF ___ de _________ de 2026." (sem vírgula, como no original)
  const dataAss = opcoes.dataAssinatura;
  const p = dataAss ? partesBrasilia(dataAss) : null;
  blocos.push({
    tipo: 'data',
    runs: p
      ? [T(`${CONFIG.CIDADE_TERMO} `), T(String(Number(p.day)), { campo: true }), T(' de '), T(MESES[Number(p.month) - 1], { campo: true }), T(` de ${p.year}.`)]
      : [T(`${CONFIG.CIDADE_TERMO} ___ de _________ de ${partesBrasilia().year}.`)]
  });
  blocos.push({ tipo: 'assinaturas' });
  return blocos;
}

// "Grade A" ou "Grade B – risco leve na lateral"
function estadoFisico(a) {
  if (!a.grade) return '';
  const obs = limpar(a.estadoObs);
  return `Grade ${a.grade}` + (obs ? ` – ${obs}` : '');
}

function enderecoCompleto(c) {
  const partes = [];
  if (limpar(c.logradouro)) partes.push(limpar(c.logradouro) + (limpar(c.numero) ? `, nº ${limpar(c.numero)}` : ''));
  if (limpar(c.complemento)) partes.push(limpar(c.complemento));
  if (limpar(c.bairro)) partes.push(limpar(c.bairro));
  if (limpar(c.cidade)) partes.push(limpar(c.cidade));
  return partes.join(', ');
}

function observacoesTradein(ti) {
  const ap = ti.aparelho || {};
  const id = [
    limpar(ap.modelo),
    limpar(ap.imei) ? `IMEI ${limpar(ap.imei)}` : '',
    limpar(ap.cor) ? `cor ${limpar(ap.cor)}` : '',
    limpar(ap.armazenamento)
  ].filter(Boolean).join(', ');
  const obs = limpar(ti.observacoes);
  return [id ? `Aparelho recebido: ${id}.` : '', obs].filter(Boolean).join(' ');
}

/* ── Termo na tela (leitura e revisão) ── */

function runsParaHtml(runs) {
  return runs.map((r) => {
    const s = document.createElement('span');
    s.textContent = r.t;
    if (r.b) s.style.fontWeight = '700';
    if (r.i) s.style.fontStyle = 'italic';
    if (r.u) s.style.textDecoration = 'underline';
    if (r.campo) s.className = 'campo-preenchido';
    if (r.marcado) s.className = 'marcado';
    return s.outerHTML;
  }).join('');
}

function renderizarTermoHtml(alvo, blocos) {
  const html = blocos.map((b) => {
    if (b.tipo === 'titulo') return `<p class="t-titulo">${b.linhas.map(escapar).join('<br>')}</p>`;
    if (b.tipo === 'secao') return `<div class="t-secao"><span>${escapar(b.num)}</span><span>${runsParaHtml(b.runs)}</span></div>`;
    if (b.tipo === 'par') return `<p>${runsParaHtml(b.runs)}</p>`;
    if (b.tipo === 'linhas') return `<div class="t-linhas">${b.itens.map((it) => `<p>${runsParaHtml(it)}</p>`).join('')}</div>`;
    if (b.tipo === 'data') return `<p class="t-centro" style="margin-top:24px">${runsParaHtml(b.runs)}</p>`;
    if (b.tipo === 'assinaturas') return `<div class="assin"><div></div><b>${esc(L.razaoSocial.toUpperCase())}</b><div></div><b>COMPRADOR</b></div>`;
    return '';
  }).join('');
  alvo.innerHTML = html + '<div class="fim-leitura" id="fim-' + alvo.id + '">— Fim do termo —</div>';
}

function escapar(s) {
  const d = document.createElement('div'); d.textContent = s; return d.innerHTML;
}

/* ═════════════════════════════ PDF (jsPDF) ═════════════════════════════
 * Página carta (612 × 792 pt). O timbrado vem de L.pdf.timbrado: lista de imagens,
 * cada uma { arquivo, x | cx, y, w, h?, alinhar?: 'direita', paginas: 'primeira' | 'todas' }.
 * Sem timbrado configurado: só o logo da loja (logos.pdf) centralizado no topo da 1ª página.
 * tituloY / corpoY / demaisPaginasY ajustam onde o texto começa (padrão para o logo simples).
 */

const PDF = {
  ML: 86, MR: 559, LH: 15, GAP: 13, FONTE: 12, FIM: 728,
  TITULO_Y: Number(L.pdf.tituloY) || 150,
  INICIO_PAG1: Number(L.pdf.corpoY) || 194,
  INICIO: Number(L.pdf.demaisPaginasY) || 90,
  numSecaoX: 114, tituloSecaoX: 122
};
PDF.W = PDF.MR - PDF.ML;

function timbradoConfigurado() {
  if (Array.isArray(L.pdf.timbrado) && L.pdf.timbrado.length) return L.pdf.timbrado;
  return L.logos.pdf ? [{ arquivo: L.logos.pdf, cx: 306, y: 40, w: 110, h: 80, paginas: 'primeira' }] : [];
}

async function carregarImagens() {
  if (imagens) return imagens;
  const itens = timbradoConfigurado();
  const out = [];
  await Promise.all(itens.map(async (it, n) => {
    const resp = await fetch(it.arquivo, { cache: 'force-cache' });
    if (!resp.ok) throw new Error(`Imagem ${it.arquivo} não carregou.`);
    const dataUrl = await blobParaDataUrl(await resp.blob());
    const dim = await dimensoes(dataUrl);
    out[n] = { ...it, dataUrl, razao: dim.h / dim.w, apelido: `timbrado${n}` };
  }));
  imagens = out;
  return out;
}

function dimensoes(src) {
  return new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = falha; i.src = src; });
}

// As fontes-padrão do PDF (Times/Helvetica) só cobrem o Windows-1252: troca o resto por "?"
const EXTRAS_1252 = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
function seguroPdf(s) {
  return String(s).replace(/[^\u0000-ÿ]/g, (ch) => (EXTRAS_1252.includes(ch) ? ch : '?'));
}

function estiloFonte(r) {
  return r.b && r.i ? 'bolditalic' : r.b ? 'bold' : r.i ? 'italic' : 'normal';
}

/**
 * Largura sem kerning, letra por letra: o doc.text() do jsPDF desenha sem kerning,
 * mas o getTextWidth() desconta pares como "Va", o que comia o espaço seguinte.
 */
const cacheLarguras = new Map();
function larguraTexto(doc, texto, estilo, tamanho) {
  doc.setFont('times', estilo); doc.setFontSize(tamanho);
  let w = 0;
  for (const ch of texto) {
    const k = estilo + tamanho + ch;
    if (!cacheLarguras.has(k)) cacheLarguras.set(k, doc.getTextWidth(ch));
    w += cacheLarguras.get(k);
  }
  return w;
}

/** Quebra runs em linhas que cabem na largura. Retorna [{ tokens:[{t,r,w,espaco}] }]. */
function quebrarLinhas(doc, runs, largura, tamanho) {
  // Tokens por run; palavras coladas em runs diferentes (ex.: "(" + "11" + ")98765") viram um grupo inseparável
  const grupos = [];
  let grupo = null;
  runs.forEach((r) => {
    const partes = seguroPdf(r.t).match(/\s+|[^\s]+/g) || [];
    partes.forEach((p) => {
      const espaco = /^\s+$/.test(p);
      const tk = { t: p, r, w: larguraTexto(doc, p, estiloFonte(r), tamanho), espaco };
      if (espaco) { grupos.push({ espaco: true, tokens: [tk], w: tk.w }); grupo = null; }
      else {
        if (!grupo) { grupo = { espaco: false, tokens: [], w: 0 }; grupos.push(grupo); }
        grupo.tokens.push(tk); grupo.w += tk.w;
      }
    });
  });

  const linhas = [];
  let atual = [], larg = 0;
  const fechar = () => {
    while (atual.length && atual[atual.length - 1].espaco) atual.pop();
    linhas.push({ tokens: atual }); atual = []; larg = 0;
  };
  for (const g of grupos) {
    if (g.espaco) { if (atual.length) { atual.push(g.tokens[0]); larg += g.w; } continue; }
    if (larg + g.w > largura && atual.length) fechar();
    if (g.w <= largura) { g.tokens.forEach((tk) => atual.push(tk)); larg += g.w; continue; }
    // Grupo maior que a linha inteira (ex.: hash): quebra por caractere
    for (const tk of g.tokens) {
      const estilo = estiloFonte(tk.r);
      let pedaco = '';
      for (const ch of tk.t) {
        const w = larguraTexto(doc, pedaco + ch, estilo, tamanho);
        if (larg + w > largura && (pedaco || atual.length)) {
          if (pedaco) atual.push({ t: pedaco, r: tk.r, w: larguraTexto(doc, pedaco, estilo, tamanho), espaco: false });
          fechar(); pedaco = ch;
        } else pedaco += ch;
      }
      if (pedaco) { const w = larguraTexto(doc, pedaco, estilo, tamanho); atual.push({ t: pedaco, r: tk.r, w, espaco: false }); larg += w; }
    }
  }
  if (atual.length) fechar();
  return linhas;
}

function desenharLinha(doc, linha, x, y, largura, alinhamento, tamanho) {
  const toks = linha.tokens;
  const total = toks.reduce((s, t) => s + t.w, 0);
  const espacos = toks.filter((t) => t.espaco).length;
  let extra = 0;
  if (alinhamento === 'justify' && espacos) extra = (largura - total) / espacos;
  if (alinhamento === 'center') x += (largura - total) / 2;
  doc.setFontSize(tamanho);
  toks.forEach((t, i) => {
    const w = t.w + (t.espaco ? extra : 0);
    if (!t.espaco) { doc.setFont('times', estiloFonte(t.r)); doc.text(t.t, x, y); }
    const sublinhado = t.r.u || t.r.campo;
    if (sublinhado) {
      const vizinhosSublinhados = !t.espaco || ((toks[i - 1] && (toks[i - 1].r.u || toks[i - 1].r.campo)) && (toks[i + 1] && (toks[i + 1].r.u || toks[i + 1].r.campo)));
      if (vizinhosSublinhados) { doc.setLineWidth(0.5); doc.line(x, y + 1.6, x + w, y + 1.6); }
    }
    x += w;
  });
}

async function gerarPdf(est, ctx) {
  const img = await carregarImagens();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  doc.setProperties({ title: `Termo ${est.codigo} - ${L.nome}`, subject: 'Termo de declarações, vistoria, entrega, recebimento, transferência de dados e garantia de aparelho telefônico', author: L.razaoSocial, creator: `Termo digital ${L.nome}` });

  let y = 0;
  const timbrado = (primeira) => {
    img.forEach((it) => {
      if (it.paginas !== 'todas' && !primeira) return;
      let w = Number(it.w) || 100, h = w * it.razao;
      if (it.h && h > it.h) { h = Number(it.h); w = h / it.razao; }
      let x = it.cx != null ? it.cx - w / 2 : Number(it.x) || 0;
      if (it.alinhar === 'direita' && it.cx == null) x += (Number(it.w) || w) - w;
      doc.addImage(it.dataUrl, 'PNG', x, Number(it.y) || 0, w, h, it.apelido, 'FAST');
    });
    if (CONFIG.DEMO) {
      // Demonstração: marca d'água diagonal em todas as páginas
      doc.setFont('helvetica', 'bold'); doc.setFontSize(54); doc.setTextColor(232);
      doc.text('DEMONSTRAÇÃO', 150, 600, { angle: 40 });
      doc.setFontSize(16);
      doc.text('SEM VALOR JURÍDICO', 230, 640, { angle: 40 });
      doc.setTextColor(0);
    }
  };
  const novaPagina = () => { doc.addPage('letter'); timbrado(false); y = PDF.INICIO; };
  const garantir = (altura) => { if (y + altura > PDF.FIM) novaPagina(); };

  timbrado(true);
  y = PDF.TITULO_Y;

  const blocos = montarTermo(est, { dataAssinatura: ctx.dataAssinatura });
  for (const b of blocos) {
    if (b.tipo === 'titulo') {
      doc.setFont('times', 'bold'); doc.setFontSize(PDF.FONTE);
      b.linhas.forEach((l) => { doc.text(seguroPdf(l), 306, y, { align: 'center' }); y += PDF.LH; });
      y = PDF.INICIO_PAG1;
      continue;
    }
    if (b.tipo === 'secao') {
      const linhas = quebrarLinhas(doc, b.runs.map((r) => ({ ...r, b: true })), PDF.MR - PDF.tituloSecaoX, PDF.FONTE);
      garantir(PDF.LH * (linhas.length + 2));
      y += 10;
      doc.setFont('times', 'bold'); doc.setFontSize(PDF.FONTE);
      doc.text(b.num, PDF.numSecaoX, y, { align: 'right' });
      linhas.forEach((l) => { desenharLinha(doc, l, PDF.tituloSecaoX, y, PDF.MR - PDF.tituloSecaoX, 'left', PDF.FONTE); y += PDF.LH; });
      y += PDF.GAP;
      continue;
    }
    if (b.tipo === 'par') {
      const linhas = quebrarLinhas(doc, b.runs, PDF.W, PDF.FONTE);
      linhas.forEach((l, i) => {
        garantir(PDF.LH);
        desenharLinha(doc, l, PDF.ML, y, PDF.W, i < linhas.length - 1 ? 'justify' : 'left', PDF.FONTE);
        y += PDF.LH;
      });
      y += PDF.GAP;
      continue;
    }
    if (b.tipo === 'linhas') {
      b.itens.forEach((it) => {
        quebrarLinhas(doc, it, PDF.W, PDF.FONTE).forEach((l) => { garantir(PDF.LH); desenharLinha(doc, l, PDF.ML, y, PDF.W, 'left', PDF.FONTE); y += PDF.LH; });
      });
      y += PDF.GAP;
      continue;
    }
    if (b.tipo === 'data') {
      garantir(PDF.LH + 200); // data + as duas assinaturas ficam juntas
      y += 14;
      quebrarLinhas(doc, b.runs, PDF.W, PDF.FONTE).forEach((l) => { desenharLinha(doc, l, PDF.ML, y, PDF.W, 'center', PDF.FONTE); y += PDF.LH; });
      continue;
    }
    if (b.tipo === 'assinaturas') {
      const assinatura = (dataUrl, rotulo) => {
        y += 62;
        const x1 = 212, x2 = 412;
        if (dataUrl) {
          const caixa = { w: 190, h: 52 };
          const r = dataUrl.razao;
          let w = caixa.w, h = w * r;
          if (h > caixa.h) { h = caixa.h; w = h / r; }
          doc.addImage(dataUrl.dataUrl, 'PNG', 312 - w / 2, y - h - 1, w, h, undefined, 'FAST');
        }
        doc.setLineWidth(0.8); doc.line(x1, y, x2, y);
        doc.setFont('times', 'bold'); doc.setFontSize(PDF.FONTE);
        doc.text(rotulo, 312, y + 20, { align: 'center' });
        y += 28;
      };
      assinatura(ctx.assinaturaLoja, seguroPdf(L.razaoSocial.toUpperCase()));
      assinatura(ctx.assinaturaCliente, 'COMPRADOR');
      continue;
    }
  }

  /* ── Página final: trilha de auditoria ── */
  novaPagina();
  const H = (txt, tam = 10, estilo = 'normal', cor = 20) => { doc.setFont('helvetica', estilo); doc.setFontSize(tam); doc.setTextColor(cor); return seguroPdf(txt); };
  doc.setFont('times', 'bold'); doc.setFontSize(PDF.FONTE); doc.setTextColor(0);
  doc.text('TRILHA DE AUDITORIA DA ASSINATURA ELETRÔNICA', 306, y, { align: 'center' });
  y += 24;

  const linhaInfo = (rotulo, valor, mono = false) => {
    doc.text(H(rotulo, 9, 'bold', 90), PDF.ML, y);
    doc.setFont(mono ? 'courier' : 'helvetica', 'normal'); doc.setFontSize(mono ? 8.5 : 10); doc.setTextColor(20);
    const linhas = doc.splitTextToSize(seguroPdf(valor), PDF.W - 130);
    doc.text(linhas, PDF.ML + 130, y);
    y += Math.max(1, linhas.length) * 12.5 + 3;
  };
  const d = est.dados;
  linhaInfo('Código do termo', est.codigo);
  linhaInfo('Hash do conteúdo', ctx.hashConteudo, true);
  linhaInfo('Comprador', `${limpar(d.comprador.nome)} · CPF/CNPJ ${limpar(d.comprador.documento)}`);
  linhaInfo('Aparelho vendido', `${limpar(d.aparelho.modelo)} · IMEI ${limpar(d.aparelho.imei)}`);
  if (d.tradein.houve) linhaInfo('Aparelho recebido', `${limpar(d.tradein.aparelho.modelo)} · IMEI ${limpar(d.tradein.aparelho.imei)}`);
  linhaInfo('Vendedor', `${L.razaoSocial} · CNPJ ${L.cnpj} (assinatura e PIN da loja)`);
  if (est.remoto) {
    linhaInfo('Local', 'A distância: o COMPRADOR assinou em aparelho próprio, pelo link de uso único enviado pelo VENDEDOR; o VENDEDOR assinou depois, no aparelho da loja');
    linhaInfo('Navegador da loja', navigator.userAgent);
  } else {
    linhaInfo('Local', `Estabelecimento do VENDEDOR, ${CONFIG.CIDADE_TERMO} (assinatura presencial no tablet da loja)`);
    linhaInfo('Navegador', navigator.userAgent);
  }

  y += 6;
  doc.text(H('Eventos (horário de Brasília)', 10, 'bold', 0), PDF.ML, y); y += 15;
  const NOMES = {
    criado: 'Termo criado pelo vendedor',
    entregue_ao_cliente: 'Tablet entregue ao cliente (dados do vendedor travados)',
    dados_do_cliente: 'Cliente preencheu os próprios dados',
    leitura_ate_o_fim: 'Cliente rolou o termo até o fim',
    aceites: 'Cliente marcou os aceites',
    selfie: 'Selfie com documento capturada',
    assinatura_cliente: 'Assinatura do comprador',
    assinatura_loja: 'Assinatura do vendedor (PIN conferido)',
    pdf_gerado: 'PDF gerado',
    link_gerado: 'Link para assinatura a distância gerado pelo vendedor',
    link_aberto: 'Comprador abriu o link',
    cliente_enviou: 'Assinatura do comprador recebida pelo link'
  };
  ctx.eventos.forEach((ev) => {
    garantir(26);
    doc.text(H(dataHoraBrasilia(new Date(ev.quando)), 9, 'normal', 60), PDF.ML, y);
    doc.text(H(NOMES[ev.evento] || ev.evento, 10, 'normal', 20), PDF.ML + 110, y);
    y += 12.5;
    if (ev.detalhes && ev.evento !== 'pdf_gerado') {
      const det = doc.splitTextToSize(H(ev.detalhes, 8.5, 'normal', 100), PDF.W - 110);
      doc.text(det, PDF.ML + 110, y); y += det.length * 10.5;
    }
    y += 3;
  });

  // Nota sobre a assinatura e o hash
  y += 6;
  const nota = 'Assinatura eletrônica entre particulares, admitida pelas partes como válida (MP 2.200-2/2001, art. 10, § 2º; Lei 14.063/2020). '
    + 'O hash do conteúdo (SHA-256) foi calculado no tablet a partir dos dados do termo, da selfie, das assinaturas e dos eventos acima (exceto "PDF gerado"), e está registrado no histórico da loja junto com o hash deste arquivo PDF.';
  const nl = doc.splitTextToSize(H(nota, 8, 'normal', 90), PDF.W);
  garantir(nl.length * 10);
  doc.text(nl, PDF.ML, y);
  y += nl.length * 10 + 14;

  // Selfie e assinaturas
  const ALT_IMG = 150;
  garantir(ALT_IMG + 18);
  doc.text(H('Selfie com documento', 9, 'bold', 90), PDF.ML, y);
  doc.text(H('Assinaturas', 9, 'bold', 90), PDF.ML + 230, y);
  y += 8;
  if (ctx.selfie) {
    const sd = await dimensoes(ctx.selfie);
    let w = 160, h = w * sd.h / sd.w; if (h > ALT_IMG) { h = ALT_IMG; w = h * sd.w / sd.h; }
    doc.addImage(ctx.selfie, 'JPEG', PDF.ML, y, w, h, undefined, 'MEDIUM');
  }
  const miniAss = (a, yy, rot) => {
    if (a) { let w = 180, h = w * a.razao; if (h > 52) { h = 52; w = h / a.razao; } doc.addImage(a.dataUrl, 'PNG', PDF.ML + 230, yy + 52 - h, w, h, undefined, 'FAST'); }
    doc.setDrawColor(200); doc.setLineWidth(0.5); doc.line(PDF.ML + 230, yy + 56, PDF.MR, yy + 56); doc.setDrawColor(0);
    doc.text(H(rot, 8.5, 'normal', 90), PDF.ML + 230, yy + 67);
  };
  miniAss(ctx.assinaturaCliente, y, `Comprador: ${limpar(d.comprador.nome)}`);
  miniAss(ctx.assinaturaLoja, y + 78, `Vendedor: ${L.razaoSocial}`);
  doc.setTextColor(0);

  /* ── Rodapé: número da página (como no original) e código do termo ── */
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(0);
    doc.text(String(i), PDF.MR, 765, { align: 'right' });
    doc.setFontSize(7); doc.setTextColor(140);
    doc.text(`Termo ${est.codigo}`, PDF.ML, 765);
    doc.setTextColor(0);
  }
  return doc.output('blob');
}

/* ═════════════════════════════ NAVEGAÇÃO ═════════════════════════════ */

const FASES = {
  's-aparelho': ['Vendedor', '1 de 4'], 's-tradein': ['Vendedor', '2 de 4'], 's-preco': ['Vendedor', '3 de 4'], 's-revisao': ['Vendedor', '4 de 4'],
  's-cliente': ['Cliente', '1 de 4'], 's-leitura': ['Cliente', '2 de 4'], 's-selfie': ['Cliente', '3 de 4'], 's-assinatura-cliente': ['Cliente', '4 de 4'],
  's-loja': ['Vendedor', 'Assinatura']
};
const historico = [];

function ir(id, { empilhar = true } = {}) {
  const atual = $('.tela.ativa');
  if (atual && empilhar && atual.id !== id) historico.push(atual.id);
  $$('.tela').forEach((t) => t.classList.toggle('ativa', t.id === id));
  const f = FASES[id];
  $('#indicador-fase').innerHTML = f && estado ? `${f[0]}<b>${f[1]}</b>` : '';
  window.scrollTo({ top: 0 });
  if (id === 's-assinatura-cliente') prepararPad('pad-cliente');
  if (id === 's-loja') prepararPad('pad-loja');
}

function voltar() {
  const destino = historico.pop();
  if (!destino) return;
  // Depois de entregue ao cliente, não volta para as telas do vendedor
  const telasVendedor = ['s-inicio', 's-aparelho', 's-tradein', 's-preco', 's-revisao', 's-entrega'];
  if (estado && estado.travado && telasVendedor.includes(destino)) { historico.push(destino); return; }
  if (destino === 's-inicio' && estado && !confirm('Cancelar este termo? Os dados preenchidos serão descartados.')) { historico.push(destino); return; }
  if (destino === 's-inicio') { estado = null; historico.length = 0; }
  ir(destino, { empilhar: false });
}

/* ═════════════════════════════ FORMULÁRIO ═════════════════════════════ */

function definir(obj, caminho, valor) {
  const ps = caminho.split('.');
  let o = obj;
  ps.slice(0, -1).forEach((p) => { if (typeof o[p] !== 'object' || o[p] === null) o[p] = {}; o = o[p]; });
  o[ps[ps.length - 1]] = valor;
}
function obter(obj, caminho) {
  return caminho.split('.').reduce((o, p) => (o == null ? undefined : o[p]), obj);
}

function criarOpcoes(grupoEl, nome, opcoes) {
  const alvo = $('.opcoes', grupoEl);
  alvo.innerHTML = opcoes.map(([valor, rotulo]) =>
    `<label><input type="radio" name="${nome}" value="${escapar(valor)}">${escapar(rotulo)}</label>`).join('');
}

// ── Catálogo de iPhones: modelos, cores e capacidades oficiais da Apple ──
// Alimenta as listas de modelo, cor e armazenamento do aparelho vendido e do recebido na troca.
// Modelo novo: acrescente uma linha no grupo certo (cores e capacidades conforme a ficha técnica da Apple).
const ARM_64_256 = ['64 GB', '128 GB', '256 GB'];
const ARM_128_512 = ['128 GB', '256 GB', '512 GB'];
const ARM_128_1T = ['128 GB', '256 GB', '512 GB', '1 TB'];
const ARM_256_1T = ['256 GB', '512 GB', '1 TB'];
const ARM_256_2T = ['256 GB', '512 GB', '1 TB', '2 TB'];
const CATALOGO_IPHONES = [
  ['iPhone 18 e Duo', [
    ['iPhone Duo', ['Céu noturno', 'Branco-estrela'], ARM_256_2T],
    ['iPhone 18 Pro Max', ['Preto', 'Prateado', 'Glacial', 'Bordô'], ARM_256_2T],
    ['iPhone 18 Pro', ['Preto', 'Prateado', 'Glacial', 'Bordô'], ARM_256_2T]
  ]],
  ['iPhone 17 e Air', [
    ['iPhone 17 Pro Max', ['Prateado', 'Laranja-cósmico', 'Azul-intenso'], ARM_256_2T],
    ['iPhone 17 Pro', ['Prateado', 'Laranja-cósmico', 'Azul-intenso'], ARM_256_1T],
    ['iPhone Air', ['Preto-espacial', 'Branco-nuvem', 'Dourado-claro', 'Azul-céu'], ARM_256_1T],
    ['iPhone 17', ['Preto', 'Branco', 'Azul-névoa', 'Sálvia', 'Lavanda'], ['256 GB', '512 GB']],
    ['iPhone 17e', ['Preto', 'Branco', 'Rosa-pálido'], ['256 GB', '512 GB']]
  ]],
  ['iPhone 16', [
    ['iPhone 16 Pro Max', ['Titânio-deserto', 'Titânio natural', 'Titânio branco', 'Titânio preto'], ARM_256_1T],
    ['iPhone 16 Pro', ['Titânio-deserto', 'Titânio natural', 'Titânio branco', 'Titânio preto'], ARM_128_1T],
    ['iPhone 16 Plus', ['Preto', 'Branco', 'Rosa', 'Verde-acinzentado', 'Ultramarino'], ARM_128_512],
    ['iPhone 16', ['Preto', 'Branco', 'Rosa', 'Verde-acinzentado', 'Ultramarino'], ARM_128_512],
    ['iPhone 16e', ['Preto', 'Branco'], ARM_128_512]
  ]],
  ['iPhone 15', [
    ['iPhone 15 Pro Max', ['Titânio natural', 'Titânio azul', 'Titânio branco', 'Titânio preto'], ARM_256_1T],
    ['iPhone 15 Pro', ['Titânio natural', 'Titânio azul', 'Titânio branco', 'Titânio preto'], ARM_128_1T],
    ['iPhone 15 Plus', ['Preto', 'Azul', 'Verde', 'Amarelo', 'Rosa'], ARM_128_512],
    ['iPhone 15', ['Preto', 'Azul', 'Verde', 'Amarelo', 'Rosa'], ARM_128_512]
  ]],
  ['iPhone 14', [
    ['iPhone 14 Pro Max', ['Preto-espacial', 'Prateado', 'Dourado', 'Roxo-profundo'], ARM_128_1T],
    ['iPhone 14 Pro', ['Preto-espacial', 'Prateado', 'Dourado', 'Roxo-profundo'], ARM_128_1T],
    ['iPhone 14 Plus', ['Meia-noite', 'Estelar', 'Azul', 'Roxo', 'Amarelo', '(PRODUCT)RED'], ARM_128_512],
    ['iPhone 14', ['Meia-noite', 'Estelar', 'Azul', 'Roxo', 'Amarelo', '(PRODUCT)RED'], ARM_128_512]
  ]],
  ['iPhone 13', [
    ['iPhone 13 Pro Max', ['Grafite', 'Dourado', 'Prateado', 'Azul-sierra', 'Verde-alpino'], ARM_128_1T],
    ['iPhone 13 Pro', ['Grafite', 'Dourado', 'Prateado', 'Azul-sierra', 'Verde-alpino'], ARM_128_1T],
    ['iPhone 13', ['Meia-noite', 'Estelar', 'Azul', 'Rosa', 'Verde', '(PRODUCT)RED'], ARM_128_512],
    ['iPhone 13 mini', ['Meia-noite', 'Estelar', 'Azul', 'Rosa', 'Verde', '(PRODUCT)RED'], ARM_128_512]
  ]],
  ['iPhone 12', [
    ['iPhone 12 Pro Max', ['Grafite', 'Prateado', 'Dourado', 'Azul-pacífico'], ARM_128_512],
    ['iPhone 12 Pro', ['Grafite', 'Prateado', 'Dourado', 'Azul-pacífico'], ARM_128_512],
    ['iPhone 12', ['Preto', 'Branco', 'Azul', 'Verde', 'Roxo', '(PRODUCT)RED'], ARM_64_256],
    ['iPhone 12 mini', ['Preto', 'Branco', 'Azul', 'Verde', 'Roxo', '(PRODUCT)RED'], ARM_64_256]
  ]],
  ['iPhone 11', [
    ['iPhone 11 Pro Max', ['Cinza-espacial', 'Prateado', 'Dourado', 'Verde-meia-noite'], ['64 GB', '256 GB', '512 GB']],
    ['iPhone 11 Pro', ['Cinza-espacial', 'Prateado', 'Dourado', 'Verde-meia-noite'], ['64 GB', '256 GB', '512 GB']],
    ['iPhone 11', ['Preto', 'Branco', 'Verde', 'Amarelo', 'Roxo', '(PRODUCT)RED'], ARM_64_256]
  ]],
  ['SE, XR e XS', [
    ['iPhone SE (3ª geração)', ['Meia-noite', 'Estelar', '(PRODUCT)RED'], ARM_64_256],
    ['iPhone SE (2ª geração)', ['Preto', 'Branco', '(PRODUCT)RED'], ARM_64_256],
    ['iPhone XR', ['Preto', 'Branco', 'Azul', 'Amarelo', 'Coral', '(PRODUCT)RED'], ARM_64_256],
    ['iPhone XS Max', ['Cinza-espacial', 'Prateado', 'Dourado'], ['64 GB', '256 GB', '512 GB']],
    ['iPhone XS', ['Cinza-espacial', 'Prateado', 'Dourado'], ['64 GB', '256 GB', '512 GB']]
  ]]
];
const IPHONE_POR_MODELO = {};
CATALOGO_IPHONES.forEach(([, modelos]) => modelos.forEach(([nome, cores, arm]) => { IPHONE_POR_MODELO[nome] = { cores, arm }; }));

function preencherSelect(sel, vazio, opcoes) {
  const atual = sel.value;
  sel.innerHTML = `<option value="">${escapar(vazio)}</option>` + opcoes.map((o) => `<option>${escapar(o)}</option>`).join('');
  sel.value = opcoes.includes(atual) ? atual : '';
  sel.disabled = !opcoes.length;
}

// Cor e armazenamento seguem o modelo escolhido; sem modelo, ficam travados.
function atualizarListasIphone() {
  $$('select[data-lista-modelo]').forEach((sel) => {
    const info = IPHONE_POR_MODELO[sel.value];
    preencherSelect($(sel.dataset.cor), info ? 'Escolha a cor' : 'Escolha o modelo primeiro', info ? info.cores : []);
    preencherSelect($(sel.dataset.arm), info ? 'Escolha' : 'Escolha o modelo primeiro', info ? info.arm : []);
  });
}

function montarListasIphone() {
  const html = '<option value="">Escolha o modelo</option>' + CATALOGO_IPHONES.map(([grupo, modelos]) =>
    `<optgroup label="${escapar(grupo)}">${modelos.map(([nome]) => `<option>${escapar(nome)}</option>`).join('')}</optgroup>`).join('');
  $$('select[data-lista-modelo]').forEach((sel) => {
    sel.innerHTML = html;
    sel.addEventListener('change', atualizarListasIphone);
  });
  atualizarListasIphone();
}

function montarFormularios() {
  montarListasIphone();
  const grupos = {
    'aparelho.condicao': Object.entries(ROTULOS.condicao),
    'aparelho.funcionamento': Object.entries(ROTULOS.funcionamento),
    'aparelho.bloqueio': Object.entries(ROTULOS.bloqueio),
    'tradein.houve': [['nao', 'Não houve aparelho na troca'], ['sim', 'Houve aparelho na troca']],
    'tradein.pagamento.forma': Object.entries(ROTULOS.forma),
    'preco.pagamento.forma': Object.entries(ROTULOS.forma)
  };
  Object.entries(grupos).forEach(([nome, ops]) => criarOpcoes($(`[data-grupo="${nome}"]`), nome, ops));

  $('#checklist').innerHTML = CHECKLIST.map((it) => `
    <div class="item grupo" data-grupo="tradein.checklist.${it.k}">
      <span class="titulo">${escapar(it.rot)}</span>
      <div class="opcoes">${it.op.map((o) => `<label><input type="radio" name="tradein.checklist.${it.k}" value="${escapar(o)}">${escapar(o)}</label>`).join('')}</div>
      ${it.extra ? `<div class="campo extra" ${it.extra.obrigatorioSe ? 'hidden' : ''} data-extra-de="${it.k}" data-mostrar-se="${it.extra.obrigatorioSe || ''}">
        <input aria-label="${escapar(it.rot)}: ${escapar(it.extra.rot)}" placeholder="${escapar(it.extra.rot)}${it.extra.obrigatorioSe ? '' : ' (opcional)'}" data-campo="tradein.checklist.${it.k}_extra" autocomplete="off"><div class="msg-erro"></div></div>` : ''}
      <div class="msg-erro"></div>
    </div>`).join('');

  // Mostrar/ocultar campos dependentes
  document.addEventListener('change', (e) => {
    const n = e.target.name || '';
    if (n === 'tradein.houve') $('#bloco-tradein').classList.toggle('oculto', e.target.value !== 'sim');
    if (n.endsWith('pagamento.forma')) {
      const cartao = e.target.closest('.cartao');
      $('.campo-parcelas', cartao).classList.toggle('oculto', e.target.value !== 'credito_parcelado');
    }
    if (n.startsWith('tradein.checklist.')) {
      const k = n.split('.').pop();
      const extra = $(`[data-extra-de="${k}"]`);
      if (extra && extra.dataset.mostrarSe) extra.hidden = e.target.value !== extra.dataset.mostrarSe;
    }
    const grupo = e.target.closest('.grupo');
    if (grupo) { grupo.classList.remove('invalido'); const m = $(':scope > .msg-erro', grupo); if (m) m.textContent = ''; }
  });

  $('#a-grade').addEventListener('change', (e) => {
    const g = e.target.value;
    $('#campo-estado-obs').classList.toggle('oculto', !g || g === 'A');
    $('#campo-estado-obs label .dica').textContent = g && g !== 'A' ? '· obrigatório' : '· opcional';
  });

  // Máscaras
  $$('[data-moeda]').forEach((el) => el.addEventListener('input', () => { el.value = formatarCentavos(centavosDe(el.value)); atualizarResumoTradein(); }));
  ['#a-bateria', '#t-parcelas', '#p-parcelas'].forEach((s) => $(s).addEventListener('input', (e) => { e.target.value = soDigitos(e.target.value); }));
  $('#c-doc').addEventListener('input', (e) => { e.target.value = mascaraDocumento(e.target.value); });
  $('#c-tel').addEventListener('input', (e) => { e.target.value = mascaraTelefone(e.target.value); });
  $('#c-cep').addEventListener('input', (e) => { e.target.value = mascaraCEP(e.target.value); if (soDigitos(e.target.value).length === 8) buscarCEP(soDigitos(e.target.value)); });
  document.addEventListener('input', (e) => {
    const c = e.target.closest('.campo');
    if (c) { c.classList.remove('invalido'); const m = $('.msg-erro', c); if (m) m.textContent = ''; }
  });
}

function lerTela(tela) {
  $$('[data-campo]', tela).forEach((el) => {
    let v = el.value;
    if (el.hasAttribute('data-moeda')) v = reaisDeCentavos(centavosDe(v));
    else v = limpar(v);
    definir(estado.dados, el.dataset.campo, v);
  });
  $$('.grupo[data-grupo]', tela).forEach((g) => {
    const marcado = $('input[type=radio]:checked', g);
    let v = marcado ? marcado.value : null;
    if (g.dataset.grupo === 'tradein.houve') v = v === null ? null : v === 'sim';
    definir(estado.dados, g.dataset.grupo, v);
  });
}

function limparFormularios() {
  $$('[data-campo]').forEach((el) => { el.value = el.id === 'a-marca' ? 'Apple' : ''; });
  atualizarListasIphone();
  $('#campo-estado-obs').classList.add('oculto');
  $$('input[type=radio], .aceite input').forEach((el) => { el.checked = false; });
  $('#bloco-tradein').classList.add('oculto');
  $$('.campo-parcelas').forEach((el) => el.classList.add('oculto'));
  $$('[data-mostrar-se]').forEach((el) => { if (el.dataset.mostrarSe) el.hidden = true; });
  $$('.invalido').forEach((el) => el.classList.remove('invalido'));
  $$('.msg-erro').forEach((el) => { el.textContent = ''; });
  $('#previa-selfie').style.backgroundImage = ''; $('#previa-selfie').classList.remove('com-foto'); $('#previa-selfie').textContent = 'Toque para abrir a câmera';
  $('#input-selfie').value = '';
  $('#btn-selfie-ok').disabled = true;
  $('#pin-final').value = '';
  Object.values(pads).forEach((p) => p.clear());
}

/* ── Validação ── */

function erroCampo(el, msg) {
  const c = el.closest('.campo'); c.classList.add('invalido'); $('.msg-erro', c).textContent = msg; return false;
}
function erroGrupo(nome, msg) {
  const g = $(`.grupo[data-grupo="${nome}"]`); g.classList.add('invalido'); $(':scope > .msg-erro', g).textContent = msg; return false;
}
function focarPrimeiroErro(tela) {
  const el = $('.invalido', tela);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); const i = $('input, textarea', el); if (i && i.type !== 'radio') i.focus({ preventScroll: true }); }
}

function obrigatorio(sel, msg = 'Preencha este campo.') {
  const el = $(sel); return limpar(el.value) ? true : erroCampo(el, msg);
}

function validarAparelho() {
  let ok = true;
  ['#a-marca', '#a-modelo', '#a-cor', '#a-arm', '#a-testes'].forEach((s) => { ok = obrigatorio(s) && ok; });
  const grade = $('#a-grade').value;
  if (!grade) ok = erroCampo($('#a-grade'), 'Escolha a grade.') && ok;
  else if (grade !== 'A' && !limpar($('#a-estado-obs').value)) ok = erroCampo($('#a-estado-obs'), 'Descreva o estado físico (obrigatório a partir da grade B).') && ok;
  ok = obrigatorio('#a-imei') && ok; // sem validação de formato (pedido da loja)
  const bat = Number($('#a-bateria').value);
  if (!$('#a-bateria').value || bat < 1 || bat > 100) ok = erroCampo($('#a-bateria'), 'Informe de 1 a 100.') && ok;
  const d = estado.dados.aparelho;
  if (!d.condicao) ok = erroGrupo('aparelho.condicao', 'Escolha a condição.') && ok;
  if (!d.funcionamento) ok = erroGrupo('aparelho.funcionamento', 'Escolha uma opção.') && ok;
  if (!d.bloqueio) ok = erroGrupo('aparelho.bloqueio', 'Escolha uma opção.') && ok;
  return ok;
}

function validarPagamento(prefixo, cartaoSel) {
  const pg = obter(estado.dados, prefixo);
  let ok = true;
  if (!pg || !pg.forma) ok = erroGrupo(`${prefixo}.forma`, 'Escolha a forma de pagamento.');
  else if (pg.forma === 'credito_parcelado') {
    const n = Number(pg.parcelas);
    const el = $(`${cartaoSel} [data-campo="${prefixo}.parcelas"]`);
    if (!n || n < 2 || n > 24) ok = erroCampo(el, 'Informe de 2 a 24 parcelas.');
  }
  return ok;
}

function validarTradein() {
  const ti = estado.dados.tradein;
  if (ti.houve === null) return erroGrupo('tradein.houve', 'Escolha uma opção.');
  if (!ti.houve) return true;
  let ok = true;
  ['#t-modelo', '#t-cor', '#t-arm'].forEach((s) => { ok = obrigatorio(s) && ok; });
  ok = obrigatorio('#t-imei') && ok; // sem validação de formato (pedido da loja)
  CHECKLIST.forEach((it) => {
    const v = ti.checklist[it.k];
    if (!v) ok = erroGrupo(`tradein.checklist.${it.k}`, 'Escolha uma opção.') && ok;
    if (it.extra && it.extra.obrigatorioSe && v === it.extra.obrigatorioSe && !limpar(ti.checklist[it.k + '_extra'])) {
      ok = erroCampo($(`[data-campo="tradein.checklist.${it.k}_extra"]`), `Diga ${it.extra.rot.toLowerCase()}.`) && ok;
    }
  });
  const total = centavosDe($('#t-vtotal').value), usado = centavosDe($('#t-vusado').value);
  if (!total) ok = erroCampo($('#t-vtotal'), 'Informe o valor.') && ok;
  if (!usado) ok = erroCampo($('#t-vusado'), 'Informe o valor.') && ok;
  if (total && usado && usado > total) ok = erroCampo($('#t-vusado'), 'O usado vale mais que o aparelho vendido. O termo não cobre esse caso.') && ok;
  ti.saldo = total && usado ? reaisDeCentavos(total - usado) : null;
  if (total && usado && total - usado > 0) ok = validarPagamento('tradein.pagamento', '#cartao-pagamento-tradein') && ok;
  else ti.pagamento = {};
  return ok;
}

function atualizarResumoTradein() {
  const total = centavosDe($('#t-vtotal').value), usado = centavosDe($('#t-vusado').value);
  const el = $('#resumo-tradein');
  if (!total && !usado) { el.innerHTML = ''; return; }
  const saldo = (total || 0) - (usado || 0);
  el.innerHTML = `
    <div><span>Aparelho vendido</span><span>${formatarCentavos(total || 0)}</span></div>
    <div><span>Aparelho do cliente</span><span>− ${formatarCentavos(usado || 0)}</span></div>
    <div class="total"><span>Saldo a pagar</span><span>${formatarCentavos(Math.max(saldo, 0))}</span></div>
    ${saldo > 0 ? `<small>${escapar(reaisPorExtenso(saldo))}</small>` : ''}`;
  $('#cartao-pagamento-tradein').classList.toggle('oculto', !(saldo > 0));
  $('#cartao-pagamento-tradein').previousElementSibling.classList.toggle('oculto', !(saldo > 0));
}

function validarPreco() {
  let ok = true;
  const v = centavosDe($('#p-valor').value);
  if (!v) ok = erroCampo($('#p-valor'), 'Informe o valor.');
  return validarPagamento('preco.pagamento', '#s-preco') && ok;
}

function validarCliente() {
  let ok = true;
  const nome = limpar($('#c-nome').value);
  if (nome.split(' ').length < 2) ok = erroCampo($('#c-nome'), 'Escreva o nome completo.') && ok;
  const doc = $('#c-doc').value;
  const nDoc = String(doc).replace(/[^A-Za-z0-9]/g, '');
  if (!(nDoc.length === 11 ? validarCPF(doc) : nDoc.length === 14 ? validarCNPJ(doc) : false)) ok = erroCampo($('#c-doc'), 'CPF ou CNPJ inválido.') && ok;
  const tel = soDigitos($('#c-tel').value);
  if (!(tel.length === 10 || tel.length === 11) || Number(tel.slice(0, 2)) < 11) ok = erroCampo($('#c-tel'), 'Telefone com DDD inválido.') && ok;
  if (soDigitos($('#c-cep').value).length !== 8) ok = erroCampo($('#c-cep'), 'CEP com 8 dígitos.') && ok;
  ['#c-rua', '#c-num', '#c-bairro', '#c-cidade'].forEach((s) => { ok = obrigatorio(s) && ok; });
  const email = limpar($('#c-email').value);
  if (!email) ok = erroCampo($('#c-email'), 'Informe o e-mail: a sua via do termo é enviada para ele.') && ok;
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) ok = erroCampo($('#c-email'), 'E-mail inválido. Confira o endereço.') && ok;
  return ok;
}

async function buscarCEP(cep) {
  try {
    const ctrl = new AbortController(); setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: ctrl.signal });
    const j = await r.json();
    if (j.erro) return;
    if (!$('#c-rua').value) $('#c-rua').value = j.logradouro || '';
    if (!$('#c-bairro').value) $('#c-bairro').value = j.bairro || '';
    if (!$('#c-cidade').value && j.localidade) $('#c-cidade').value = `${j.localidade}/${j.uf}`;
    if (j.logradouro) $('#c-num').focus();
  } catch (e) { /* sem internet ou CEP fora do ar: o cliente digita */ }
}

/* ═════════════════════════════ LEITURA ═════════════════════════════ */

let observadorLeitura = null;
function prepararLeitura() {
  const alvo = $('#termo-leitura');
  renderizarTermoHtml(alvo, montarTermo(estado));
  alvo.scrollTop = 0;
  estado.inicioLeitura = Date.now();
  const liberado = estado.eventos.some((e) => e.evento === 'leitura_ate_o_fim');
  definirAceitesHabilitados(liberado);
  if (observadorLeitura) observadorLeitura.disconnect();
  observadorLeitura = new IntersectionObserver((ents) => {
    if (ents.some((en) => en.isIntersecting)) {
      if (!estado.eventos.some((e) => e.evento === 'leitura_ate_o_fim')) {
        registrarEvento('leitura_ate_o_fim', `Tempo na tela de leitura: ${Math.round((Date.now() - estado.inicioLeitura) / 1000)} s`);
      }
      definirAceitesHabilitados(true);
      observadorLeitura.disconnect();
    }
  }, { threshold: 0.5 });
  observadorLeitura.observe($('#fim-termo-leitura'));
}
function definirAceitesHabilitados(sim) {
  $$('.aceite').forEach((a) => { a.classList.toggle('desabilitado', !sim); $('input', a).disabled = !sim; });
  $('#aviso-rolar').classList.toggle('oculto', sim);
  atualizarBotaoLeitura();
}
function atualizarBotaoLeitura() {
  $('#btn-leitura-ok').disabled = !$$('.aceite input').every((i) => i.checked && !i.disabled);
}

/* ═════════════════════════════ SELFIE ═════════════════════════════ */

/**
 * Original: o arquivo da câmera, sem compressão nem redução, é o que vai para o Drive (e o que o hash prova).
 * dataUrl: mesma resolução, só girada conforme o EXIF, em JPEG de qualidade máxima, para o PDF e a prévia.
 */
async function prepararSelfie(blob, tipo, lastModified) {
  const url = URL.createObjectURL(blob);
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const original = await blobParaDataUrl(blob);
    const imagem = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = url; });
    const cv = document.createElement('canvas');
    cv.width = imagem.naturalWidth; cv.height = imagem.naturalHeight;
    cv.getContext('2d').drawImage(imagem, 0, 0);
    const dataUrl = cv.toDataURL('image/jpeg', 1);
    const idadeSeg = lastModified ? Math.max(0, Math.round((Date.now() - lastModified) / 1000)) : 0;
    return { dataUrl, original, tipo, sha256: await sha256Hex(bytes), bytes: bytes.length, largura: imagem.naturalWidth, altura: imagem.naturalHeight, idadeSeg };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function processarSelfie(arquivo) {
  $('#erro-selfie').textContent = '';
  if (!arquivo || !/^image\//.test(arquivo.type)) { $('#erro-selfie').textContent = 'Não foi possível ler a foto. Tente de novo.'; return; }
  try {
    estado.selfie = await prepararSelfie(arquivo, arquivo.type, arquivo.lastModified || Date.now());
    const dataUrl = estado.selfie.dataUrl;
    const p = $('#previa-selfie');
    p.style.backgroundImage = `url(${dataUrl})`; p.classList.add('com-foto'); p.textContent = '.';
    $('#btn-refazer-selfie').textContent = 'Tirar outra';
    $('#btn-selfie-ok').disabled = false;
  } catch (e) {
    $('#erro-selfie').textContent = 'Não foi possível ler a foto. Tente de novo.';
  }
}

/* ═════════════════════════════ ASSINATURAS ═════════════════════════════ */

function prepararPad(id) {
  const cv = document.getElementById(id);
  const razao = Math.max(window.devicePixelRatio || 1, 1);
  const larg = cv.offsetWidth, alt = cv.offsetHeight;
  if (!pads[id]) pads[id] = new SignaturePad(cv, { penColor: '#0b1f4d', minWidth: 0.8, maxWidth: 2.6, backgroundColor: 'rgba(0,0,0,0)' });
  const dados = pads[id].toData();
  cv.width = larg * razao; cv.height = alt * razao;
  cv.getContext('2d').scale(razao, razao);
  pads[id].clear();
  if (dados.length) pads[id].fromData(dados);
}

/** PNG da assinatura recortado ao traço, para caber bem sobre a linha do PDF. */
async function exportarAssinatura(id) {
  const pad = pads[id];
  const cv = document.getElementById(id);
  const ctx = cv.getContext('2d');
  const { width: w, height: h } = cv;
  const px = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  const m = 8;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  const dataUrl = out.toDataURL('image/png');
  return { dataUrl, razao: out.height / out.width, tracos: pad.toData().length, sha256: await sha256Hex(dataUrlParaBytes(dataUrl)) };
}

function assinaturaValida(id, erroSel) {
  const pad = pads[id];
  const pontos = pad.toData().reduce((s, t) => s + t.points.length, 0);
  if (pad.isEmpty() || pontos < 15) { $(erroSel).textContent = 'Assine no quadro acima.'; return false; }
  $(erroSel).textContent = '';
  return true;
}

/* ═════════════════════════════ RECEPTOR (Apps Script) ═════════════════════════════ */

async function chamarReceptor(corpo) {
  if (!CONFIG.RECEPTOR_URL) throw Object.assign(new Error('Receptor não configurado.'), { codigo: 'sem_receptor' });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), CONFIG.TEMPO_LIMITE_ENVIO_MS);
  try {
    const r = await fetch(CONFIG.RECEPTOR_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // "simple request": sem preflight de CORS
      body: JSON.stringify(corpo),
      redirect: 'follow',
      signal: ctrl.signal
    });
    if (!r.ok) throw new Error(`Receptor respondeu ${r.status}.`);
    const json = await r.json();
    if (json && json.erro === 'sessao') exigirEntrada(json.mensagem);
    return json;
  } finally {
    clearTimeout(t);
  }
}

/** Confere o PIN digitado de novo (assinatura da loja). Exige a sessão aberta na entrada. */
async function conferirPin(pin) {
  if (!CONFIG.RECEPTOR_URL) return { ok: true, semReceptor: true };
  return chamarReceptor({ acao: 'conferir_pin', pin: pinSessao, pinConfirmacao: pin });
}

/* ═════════════════════════════ FINALIZAÇÃO ═════════════════════════════ */

async function finalizar() {
  const btn = $('#btn-finalizar');
  if (!assinaturaValida('pad-loja', '#erro-pad-loja')) return;

  // A assinatura da loja sempre exige o PIN de novo (fica registrado na auditoria)
  const pin = $('#pin-final').value;
  $('#erro-pin-final').textContent = '';
  if (CONFIG.RECEPTOR_URL) {
    if (!pin) { $('#erro-pin-final').textContent = 'Digite o PIN da loja.'; return; }
    btn.disabled = true; btn.textContent = 'Conferindo PIN…';
    try {
      const r = await conferirPin(pin);
      if (!r.ok) { if (r.erro !== 'sessao') $('#erro-pin-final').textContent = r.mensagem || 'PIN incorreto.'; return; }
    } catch (e) {
      $('#erro-pin-final').textContent = 'Sem conexão para conferir o PIN. Confira a internet e tente de novo.';
      return;
    } finally {
      btn.disabled = false; btn.textContent = 'Finalizar e gerar PDF';
    }
    $('#pin-final').value = '';
  }

  estado.assinaturas.loja = await exportarAssinatura('pad-loja');
  registrarEvento('assinatura_loja', `${estado.assinaturas.loja.tracos} traço(s)`);
  ir('s-final');
  $('#final-codigo').textContent = estado.codigo;
  $('#st-email').classList.add('oculto');
  $('#final-resumo').textContent = `${limpar(estado.dados.comprador.nome)} · ${limpar(estado.dados.aparelho.modelo)}`;
  definirStatus('#st-pdf', 'andamento', 'Gerando…');
  definirStatus('#st-drive', '', 'Aguardando o PDF…');

  try {
    const dataAssinatura = new Date();
    const conteudo = {
      codigo: estado.codigo,
      dados: estado.dados,
      eventos: estado.eventos,
      selfieSha256: estado.selfie.sha256,
      assinaturaClienteSha256: estado.assinaturas.cliente.sha256,
      assinaturaLojaSha256: estado.assinaturas.loja.sha256
    };
    const hashConteudo = await sha256Hex(JSON.stringify(conteudo));
    registrarEvento('pdf_gerado', `Hash do conteúdo: ${hashConteudo}`);

    const blob = await gerarPdf(estado, {
      dataAssinatura,
      hashConteudo,
      eventos: estado.eventos,
      selfie: estado.selfie.dataUrl,
      assinaturaCliente: estado.assinaturas.cliente,
      assinaturaLoja: estado.assinaturas.loja
    });
    const nome = `${estado.codigo} - ${nomeArquivo(estado.dados.comprador.nome)}.pdf`;
    estado.pdf = { blob, nome, hashConteudo, assinadoEm: dataHoraBrasilia(dataAssinatura) };
    // Nada é baixado: o PDF fica só na memória da página até ir para o Drive e para o cliente
    definirStatus('#st-pdf', 'ok', 'Pronto, só na memória desta página (nada fica salvo no aparelho).');
    $('#final-hash').textContent = `Hash do conteúdo (SHA-256): ${hashConteudo}`;
    $('#btn-enviar-cliente').disabled = false;
  } catch (e) {
    console.error(e);
    definirStatus('#st-pdf', 'erro', 'Não foi possível gerar o PDF. Recarregue a página e refaça o termo.');
    return;
  }
  await enviarAoDrive();
}

function nomeArquivo(s) {
  return limpar(s).replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'cliente';
}

function definirStatus(sel, classe, msg) {
  const el = $(sel);
  el.className = `status ${classe}`;
  $('.msg', el).innerHTML = msg;
}

function baixarPdf() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(estado.pdf.blob);
  a.download = estado.pdf.nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function enviarAoDrive() {
  $('#btn-reenviar-drive').classList.add('oculto');
  if (!CONFIG.RECEPTOR_URL) {
    if (CONFIG.DEMO) definirStatus('#st-drive', '', 'Demonstração: na versão da loja, o termo vai para o Google Drive e a via do cliente sai por e-mail. Aqui, baixe o PDF.');
    else definirStatus('#st-drive', 'erro', 'Receptor não configurado: o termo <b>não</b> foi gravado no Drive.');
    $('#btn-baixar-contingencia').classList.remove('oculto');
    return;
  }
  estado.tentativasDrive = (estado.tentativasDrive || 0) + 1;
  definirStatus('#st-drive', 'andamento', 'Gravando no Drive…');
  try {
    const pdfBase64 = (await blobParaDataUrl(estado.pdf.blob)).split(',')[1];
    const r = await chamarReceptor({
      acao: 'salvar',
      pin: pinSessao,
      termo: {
        codigo: estado.codigo,
        assinadoEm: estado.pdf.assinadoEm,
        hashConteudo: estado.pdf.hashConteudo,
        dados: estado.dados,
        eventos: estado.eventos,
        remoto: !!(estado.remoto && estado.remoto.pendente)
      },
      pdfBase64,
      selfieBase64: estado.selfie.original.split(',')[1],
      selfieTipo: estado.selfie.tipo
    });
    if (!r.ok) {
      if (r.erro === 'pin') pinSessao = '';
      throw new Error(r.mensagem || 'O receptor recusou o termo.');
    }
    estado.resultadoDrive = r;
    if (r.email) {
      $('#st-email').classList.remove('oculto');
      const destino = escapar(limpar(estado.dados.comprador.email));
      if (r.email === 'Sim') definirStatus('#st-email', 'ok', `Via enviada para ${destino}.`);
      else definirStatus('#st-email', 'erro', `Não enviado: ${escapar(r.email.replace(/^Não \(|\)$/g, ''))}. Use “Enviar ao cliente” pelo WhatsApp.`);
    }
    definirStatus('#st-drive', 'ok', `Gravado no Drive e no Histórico de Termos. <a href="${escapar(r.linkPdf)}" target="_blank" rel="noopener">Abrir no Drive</a>`);
  } catch (e) {
    const msg = e.name === 'AbortError' ? 'A internet demorou demais.' : e.message;
    const contingencia = estado.tentativasDrive >= 2;
    definirStatus('#st-drive', 'erro', `Não gravou no Drive: ${escapar(msg)} ` + (contingencia
      ? 'Baixe o PDF como contingência e envie à loja depois. Não feche esta página antes.'
      : 'O PDF continua na memória: tente de novo antes de fechar esta página.'));
    $('#btn-reenviar-drive').classList.remove('oculto');
    // Download só como contingência: depois de falhar também no "Tentar de novo"
    $('#btn-baixar-contingencia').classList.toggle('oculto', !contingencia);
    if (!pinSessao) { $('#btn-reenviar-drive').textContent = 'Entrar de novo e gravar'; }
  }
}

async function enviarAoCliente() {
  const arquivo = new File([estado.pdf.blob], estado.pdf.nome, { type: 'application/pdf' });
  const primeiroNome = limpar(estado.dados.comprador.nome).split(' ')[0];
  const texto = `Olá, ${primeiroNome}! Segue a sua via do termo de compra do ${limpar(estado.dados.aparelho.modelo)} na ${L.nome}. Código do termo: ${estado.codigo}. Qualquer dúvida, é só chamar por aqui.`;
  if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    try {
      await navigator.share({ files: [arquivo], title: `Termo ${estado.codigo}`, text: texto });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // o vendedor fechou a janela de compartilhar
    }
  }
  // Navegador sem compartilhamento de arquivo (contingência): baixa o PDF e abre o WhatsApp com a mensagem pronta
  baixarPdf();
  const tel = soDigitos(estado.dados.comprador.telefone);
  const url = `https://wa.me/55${tel}?text=${encodeURIComponent(texto + ' (o PDF segue anexado)')}`;
  window.open(url, '_blank', 'noopener');
}

/* ═════════════════════════════ HISTÓRICO ═════════════════════════════ */

/** Mostra a etapa do PIN ou a da busca, conforme houver PIN válido na sessão. */
function mostrarEtapaHistorico(mensagemPin = '') {
  const temPin = !!pinSessao;
  $('#hist-pin').classList.toggle('oculto', temPin);
  $('#hist-busca').classList.toggle('oculto', !temPin);
  if (!temPin) $('#resultados-hist').classList.add('oculto');
  $('#erro-pin-hist').textContent = mensagemPin;
  setTimeout(() => (temPin ? $('#busca-hist') : $('#pin-hist')).focus(), 50);
}

async function entrarHistorico() {
  const pin = $('#pin-hist').value;
  if (!CONFIG.RECEPTOR_URL) { $('#erro-pin-hist').textContent = MSG_SEM_RECEPTOR; return; }
  if (!pin) { $('#erro-pin-hist').textContent = 'Digite o PIN da loja.'; return; }
  const btn = $('#btn-entrar-hist');
  btn.disabled = true; btn.textContent = 'Conferindo…';
  try {
    const r = await conferirPin(pin);
    if (!r.ok) { $('#erro-pin-hist').textContent = r.mensagem || 'PIN incorreto.'; return; }
    pinSessao = pin;
    $('#pin-hist').value = '';
    mostrarEtapaHistorico();
  } catch (e) {
    $('#erro-pin-hist').textContent = 'Não foi possível conferir o PIN. Confira a internet.';
  } finally {
    btn.disabled = false; btn.textContent = 'Entrar';
  }
}

async function buscarHistorico() {
  const erro = $('#erro-hist');
  erro.textContent = '';
  const consulta = limpar($('#busca-hist').value);
  if (!pinSessao) { mostrarEtapaHistorico(); return; }
  if (consulta.length < 3) { erro.textContent = 'Digite pelo menos 3 caracteres.'; return; }
  const btn = $('#btn-buscar');
  btn.disabled = true; btn.textContent = 'Buscando…';
  try {
    const r = await chamarReceptor({ acao: 'buscar', pin: pinSessao, consulta });
    if (!r.ok) {
      // PIN da sessão deixou de valer (ex.: PIN trocado): volta para a etapa do PIN
      if (r.erro === 'pin' || r.erro === 'bloqueado') { pinSessao = ''; mostrarEtapaHistorico(r.mensagem); return; }
      erro.textContent = r.mensagem; return;
    }
    const alvo = $('#resultados-hist');
    alvo.classList.remove('oculto');
    alvo.innerHTML = r.resultados.length
      ? r.resultados.map((x) => `
        <div class="resultado">
          <div class="linha1"><b>${escapar(x.comprador)}</b><span class="hash">${escapar(x.codigo)}</span></div>
          <div class="meta">${escapar(x.registradoEm)} · CPF/CNPJ ${escapar(x.documento)}</div>
          <div class="meta">Vendido: ${escapar(x.modeloVendido)} · IMEI ${escapar(x.imeiVendido)}</div>
          ${x.tradein === 'Sim' ? `<div class="meta">Recebido na troca: ${escapar(x.modeloRecebido)} · IMEI ${escapar(x.imeiRecebido)}</div>` : ''}
          <div><a href="${escapar(x.linkPdf)}" target="_blank" rel="noopener">Abrir PDF no Drive</a></div>
        </div>`).join('')
      : '<p class="sub" style="margin:0">Nenhum termo encontrado.</p>';
  } catch (e) {
    erro.textContent = 'Não foi possível buscar. Confira a internet.';
  } finally {
    btn.disabled = false; btn.textContent = 'Buscar';
  }
}

/* ═════════════════════════════ PAINEL ═════════════════════════════ */

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const reais0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

async function carregarPainel() {
  const erro = $('#erro-painel');
  erro.textContent = '';
  const pin = pinSessao || $('#pin-painel').value;
  if (!CONFIG.RECEPTOR_URL) { erro.textContent = MSG_SEM_RECEPTOR; return; }
  if (!pin) { erro.textContent = 'Digite o PIN da loja.'; return; }
  const btns = [$('#btn-carregar-painel'), $('#btn-atualizar-painel')];
  btns.forEach((b) => { b.disabled = true; });
  try {
    const r = await chamarReceptor({ acao: 'painel', pin });
    if (!r.ok) {
      if (r.erro === 'pin') { pinSessao = ''; $('#painel-pin').classList.remove('oculto'); $('#painel-conteudo').classList.add('oculto'); }
      erro.textContent = r.mensagem || 'Não foi possível abrir o painel.';
      return;
    }
    pinSessao = pin;
    $('#pin-painel').value = '';
    $('#painel-pin').classList.add('oculto');
    $('#painel-conteudo').classList.remove('oculto');
    renderizarPainel(r);
  } catch (e) {
    erro.textContent = 'Não foi possível abrir o painel. Confira a internet.';
  } finally {
    btns.forEach((b) => { b.disabled = false; });
  }
}

function renderizarPainel(r) {
  const s = r.resumo;
  $('#painel-atualizado').textContent = `Atualizado em ${r.atualizadoEm}. Contém dados de clientes: não deixe a tela aberta no balcão.`;
  linhasTabela = r.termos || [];
  $('#filtro-tabela').value = '';
  renderizarTabela();
  const tiles = [
    ['Termos assinados', String(s.total), ''],
    ['Neste mês', String(s.mes), ''],
    ['Valor dos aparelhos vendidos', reais0.format(s.valor), ''],
    ['Ticket médio', reais0.format(s.total ? s.valor / s.total : 0), ''],
    ['Com aparelho na troca', String(s.comTroca), s.total ? `${Math.round((s.comTroca / s.total) * 100)}% dos termos` : ''],
    ['Recebido em usados', reais0.format(s.valorUsados), ''],
    ['Vias enviadas por e-mail', String(s.emails), ''],
    ['Incompletos', String(s.incompletos || 0), 'fora da conta do painel']
  ];
  $('#painel-tiles').innerHTML = tiles.map(([rot, num, det]) =>
    `<div class="tile"><div class="rot">${escapar(rot)}</div><div class="num">${escapar(num)}</div>${det ? `<div class="det">${escapar(det)}</div>` : ''}</div>`).join('');

  // Colunas por mês (uma série, uma cor; valor escrito em cima de cada coluna)
  const max = Math.max(1, ...r.porMes.map((m) => m.termos));
  $('#painel-meses').innerHTML = r.porMes.map((m) => {
    const [ano, mes] = m.mes.split('-');
    const h = (m.termos / max) * 100;
    const dica = `${MESES_CURTOS[Number(mes) - 1]}/${ano}: ${m.termos} termo(s), ${reais0.format(m.valor)}`;
    return `<div class="coluna" title="${escapar(dica)}"><span class="qtd" style="bottom:calc(${h}% + 2px)">${m.termos || ''}</span><div class="valor-barra${m.termos ? '' : ' zero'}" style="height:${h}%"></div></div>`;
  }).join('');
  $('#painel-meses').setAttribute('aria-label', r.porMes.map((m) => `${m.mes}: ${m.termos}`).join('; '));
  $('#painel-meses-rotulos').innerHTML = r.porMes.map((m) => `<span>${MESES_CURTOS[Number(m.mes.split('-')[1]) - 1]}</span>`).join('');

  const barras = (alvo, itens) => {
    const mx = Math.max(1, ...itens.map((i) => i.termos));
    $(alvo).innerHTML = itens.length ? itens.map((i) =>
      `<div class="barra" title="${escapar(i.nome)}: ${i.termos} termo(s)"><span class="nome">${escapar(i.nome)}</span>
        <span class="trilho"><span class="valor-barra${i.termos ? '' : ' zero'}" style="width:${(i.termos / mx) * 82}%"></span><span class="qtd">${i.termos}</span></span></div>`).join('')
      : '<p class="sub" style="margin:0">Sem termos ainda.</p>';
  };
  barras('#painel-modelos', r.modelos);
  barras('#painel-pagamentos', r.pagamentos);
  barras('#painel-grades', r.grades);
}

let linhasTabela = [];
const reais2 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function renderizarTabela() {
  const f = limpar($('#filtro-tabela').value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const fd = soDigitos(f);
  const visiveis = linhasTabela.filter((t) => {
    if (!f) return true;
    const texto = [t.codigo, t.comprador, t.modelo, t.modeloRecebido, t.pagamento, t.email].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (texto.includes(f)) return true;
    return fd.length >= 3 && [t.documento, t.telefone, t.imei, t.imeiRecebido].some((v) => soDigitos(v).includes(fd));
  });
  const c = (v) => escapar(v == null ? '' : String(v));
  $('#tabela-termos').innerHTML = visiveis.map((t) => `<tr class="${t.status === 'Incompleto' ? 'incompleto' : ''}">
    <td><select class="status" data-status-codigo="${c(t.codigo)}" aria-label="Status do termo ${c(t.codigo)}">
      <option${t.status !== 'Incompleto' ? ' selected' : ''}>Finalizado</option><option${t.status === 'Incompleto' ? ' selected' : ''}>Incompleto</option></select></td>
    <td>${c(t.data)}</td><td>${c(t.codigo)}</td><td>${c(t.comprador)}</td><td>${c(t.documento)}</td><td>${c(t.telefone)}</td>
    <td>${c(t.modelo)}</td><td>${c(t.imei)}</td><td>${c(t.grade)}</td><td>${c(t.tradein)}</td><td>${c(t.modeloRecebido)}</td><td>${c(t.imeiRecebido)}</td>
    <td class="num">${t.valor ? reais2.format(t.valor) : ''}</td><td class="num">${t.valorUsado ? reais2.format(t.valorUsado) : ''}</td><td class="num">${t.saldo ? reais2.format(t.saldo) : ''}</td>
    <td>${c(t.pagamento)}</td><td>${c(t.email)}</td><td>${c(t.emailEnviado)}</td>
    <td>${t.linkPdf ? `<a href="${c(t.linkPdf)}" target="_blank" rel="noopener">Abrir</a>` : ''}</td></tr>`).join('')
    || '<tr><td colspan="19" style="text-align:center;color:var(--ink-mute)">Nenhum termo.</td></tr>';
  $('#tabela-rodape').textContent = `${visiveis.length} de ${linhasTabela.length} termo(s)` +
    (linhasTabela.length >= 500 ? ' · mostrando os 500 mais recentes' : '') + ' · o PDF abre no Drive, logado na conta da loja.';
}

/* ═════════════════════════════ VENDA A DISTÂNCIA ═════════════════════════════ */

const PREFIXO_LINK = '#c=';
let linkGerado = null;

function urlBaseTermo() {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

async function gerarLink() {
  const erro = $('#erro-link');
  erro.textContent = '';
  const pin = pinSessao || $('#pin-link').value;
  if (!CONFIG.RECEPTOR_URL) { erro.textContent = MSG_SEM_RECEPTOR; return; }
  if (!pin) { erro.textContent = 'Digite o PIN da loja.'; return; }
  const btn = $('#btn-gerar-link');
  btn.disabled = true; btn.textContent = 'Gerando…';
  try {
    const r = await chamarReceptor({ acao: 'criar_link', pin, termo: { codigo: estado.codigo, dados: estado.dados, eventos: estado.eventos } });
    if (!r.ok) { if (r.erro === 'pin') pinSessao = ''; erro.textContent = r.mensagem || 'Não foi possível gerar o link.'; return; }
    pinSessao = pin;
    $('#pin-link').value = '';
    linkGerado = { url: urlBaseTermo() + PREFIXO_LINK + r.token, expira: r.expiraEm, modelo: limpar(estado.dados.aparelho.modelo) };
    estado = null; // nada fica neste aparelho: o termo agora está no receptor
    $('#link-url').value = linkGerado.url;
    $('#link-expira').textContent = r.expiraEm;
    $('#link-pin').classList.add('oculto');
    $('#link-pronto').classList.remove('oculto');
  } catch (e) {
    erro.textContent = 'Não foi possível gerar o link. Confira a internet.';
  } finally {
    btn.disabled = false; btn.textContent = 'Gerar link';
  }
}

function mensagemLink() {
  return `Olá! Aqui é da ${L.nome}. Para concluir a compra do ${linkGerado.modelo}, confira e assine o termo por este link: ${linkGerado.url}\nO link vale até ${linkGerado.expira}.`;
}

/** Cliente abriu o link: carrega do receptor os dados do vendedor e começa pela etapa do cliente. */
async function abrirComoCliente(token) {
  ir('s-remoto-fim', { empilhar: false });
  $('#remoto-fim-titulo').textContent = 'Abrindo o termo…';
  $('#remoto-fim-texto').textContent = 'Só um instante.';
  try {
    const r = await chamarReceptor({ acao: 'abrir_link', token, navegador: navigator.userAgent });
    if (!r.ok) { $('#link-erro-texto').textContent = r.mensagem || 'Link inválido.'; ir('s-link-erro', { empilhar: false }); return; }
    estado = novoEstado();
    estado.codigo = r.codigo;
    estado.travado = true;
    estado.remoto = { token };
    estado.eventos = r.eventos || [];
    estado.dados = { aparelho: r.dados.aparelho || {}, tradein: r.dados.tradein || { houve: false }, preco: r.dados.preco || {}, comprador: {} };
    historico.length = 0;
    ir('s-cliente', { empilhar: false });
  } catch (e) {
    $('#link-erro-texto').textContent = 'Sem conexão. Confira a internet e abra o link de novo.';
    ir('s-link-erro', { empilhar: false });
  }
}

async function enviarComoCliente() {
  ir('s-remoto-fim', { empilhar: false });
  $('#remoto-fim-titulo').textContent = 'Enviando sua assinatura…';
  $('#remoto-fim-texto').textContent = 'Não feche esta página. Pode levar até 1 minuto por causa da foto.';
  $('#btn-remoto-reenviar').classList.add('oculto');
  try {
    const r = await chamarReceptor({
      acao: 'cliente_enviar',
      token: estado.remoto.token,
      navegador: navigator.userAgent,
      comprador: estado.dados.comprador,
      eventos: estado.eventos.filter((e) => ['dados_do_cliente', 'leitura_ate_o_fim', 'aceites', 'selfie', 'assinatura_cliente'].includes(e.evento)),
      selfieBase64: estado.selfie.original.split(',')[1],
      selfieTipo: estado.selfie.tipo,
      assinaturaCliente: estado.assinaturas.cliente
    });
    if (!r.ok && r.erro !== 'link_usado') throw new Error(r.mensagem || 'Não foi possível enviar.');
    estado = null; // nada fica neste aparelho
    $('#remoto-fim-titulo').textContent = 'Pronto! Assinatura enviada';
    $('#remoto-fim-texto').textContent = `A ${L.nome} vai conferir e assinar o termo. Você recebe a sua via em PDF no e-mail informado. Já pode fechar esta página.`;
  } catch (e) {
    $('#remoto-fim-titulo').textContent = 'Não foi possível enviar';
    $('#remoto-fim-texto').textContent = `${e.name === 'AbortError' ? 'A internet demorou demais.' : e.message} Sua assinatura continua nesta página: confira a internet e tente de novo, sem fechar.`;
    $('#btn-remoto-reenviar').classList.remove('oculto');
  }
}

/* ── Pendentes (loja) ── */

async function entrarPendentes() {
  if (!CONFIG.RECEPTOR_URL) { $('#erro-pin-pend').textContent = MSG_SEM_RECEPTOR; return; }
  const pin = pinSessao || $('#pin-pend').value;
  if (!pin) { $('#erro-pin-pend').textContent = 'Digite o PIN da loja.'; return; }
  const btn = $('#btn-entrar-pend');
  btn.disabled = true;
  try {
    const r = await chamarReceptor({ acao: 'listar_pendentes', pin });
    if (!r.ok) {
      if (r.erro === 'pin' || r.erro === 'bloqueado') { pinSessao = ''; mostrarPinPendentes(r.mensagem); return; }
      $('#erro-pend').textContent = r.mensagem; return;
    }
    pinSessao = pin;
    $('#pin-pend').value = '';
    $('#pend-pin').classList.add('oculto');
    renderizarPendentes(r.pendentes);
  } catch (e) {
    $('#erro-pin-pend').textContent = 'Não foi possível carregar. Confira a internet.';
  } finally {
    btn.disabled = false;
  }
}

function mostrarPinPendentes(msg = '') {
  $('#pend-pin').classList.remove('oculto');
  $('#pend-lista').classList.add('oculto');
  $('#erro-pin-pend').textContent = msg;
}

const STATUS_PEND = {
  aguardando_cliente: 'Aguardando o cliente assinar',
  aguardando_loja: 'Cliente assinou: falta a loja',
  expirado: 'Link expirado'
};

function renderizarPendentes(lista) {
  const alvo = $('#pend-lista');
  alvo.classList.remove('oculto');
  $('#erro-pend').textContent = '';
  alvo.innerHTML = lista.length ? lista.map((p) => `
    <div class="resultado">
      <div class="linha1"><b>${escapar(p.comprador || 'Cliente ainda não preencheu')}</b><span class="hash">${escapar(p.codigo)}</span></div>
      <div class="meta">${escapar(p.modelo)} · criado em ${escapar(p.criadoEm)}${p.status === 'aguardando_cliente' ? ` · vale até ${escapar(p.expiraEm)}` : ''}</div>
      <div class="meta"><b>${escapar(STATUS_PEND[p.status] || p.status)}</b></div>
      <div class="acoes" style="margin-top:8px">
        ${p.status === 'aguardando_loja' ? `<button class="btn btn-ouro" type="button" data-abrir-pend="${escapar(p.codigo)}">Conferir e assinar</button>` : ''}
        <button class="btn btn-sec" type="button" data-cancelar-pend="${escapar(p.codigo)}">Cancelar</button>
      </div>
    </div>`).join('') : '<p class="sub" style="margin:0">Nenhum termo pendente.</p>';
}

async function abrirPendente(codigo) {
  $('#erro-pend').textContent = 'Abrindo…';
  try {
    const r = await chamarReceptor({ acao: 'abrir_pendente', pin: pinSessao, codigo });
    if (!r.ok) { if (r.erro === 'pin') { pinSessao = ''; mostrarPinPendentes(r.mensagem); } else $('#erro-pend').textContent = r.mensagem; return; }
    const p = r.pendente;
    estado = novoEstado();
    estado.codigo = p.codigo;
    estado.travado = true;
    estado.remoto = { pendente: true };
    estado.dados = p.dados;
    estado.eventos = p.eventos || [];
    estado.assinaturas.cliente = p.assinaturaCliente;
    const blob = new Blob([dataUrlParaBytes(`data:${p.selfieTipo};base64,${p.selfieBase64}`)], { type: p.selfieTipo });
    estado.selfie = await prepararSelfie(blob, p.selfieTipo, 0);
    $('#erro-pend').textContent = '';
    const d = estado.dados;
    $('#pend-resumo').textContent = `${limpar(d.comprador.nome)} · ${limpar(d.aparelho.modelo)} · termo ${estado.codigo}`;
    $('#pend-selfie').style.backgroundImage = `url(${estado.selfie.dataUrl})`;
    $('#pend-assinatura').src = estado.assinaturas.cliente.dataUrl;
    renderizarTermoHtml($('#termo-pendente'), montarTermo(estado));
    ir('s-pend-conferir');
  } catch (e) {
    $('#erro-pend').textContent = 'Não foi possível abrir o termo. Confira a internet.';
  }
}

async function cancelarPendente(codigo) {
  if (!confirm(`Cancelar o termo ${codigo}? O link deixa de funcionar e os dados enviados pelo cliente vão para a lixeira do Drive.`)) return;
  try {
    const r = await chamarReceptor({ acao: 'cancelar_link', pin: pinSessao, codigo });
    if (!r.ok) { $('#erro-pend').textContent = r.mensagem; return; }
    estado = null;
    ir('s-pendentes', { empilhar: false });
    entrarPendentes();
  } catch (e) {
    $('#erro-pend').textContent = 'Não foi possível cancelar. Confira a internet.';
  }
}

/* ═════════════════════════════ ENTRADA DA LOJA ═════════════════════════════ */

let captchaToken = '';
let captchaWidget = null;
let telaAposEntrar = 's-inicio';

function carregarCaptcha() {
  if (!CONFIG.TURNSTILE_SITEKEY || window.turnstile) return;
  window.aoCarregarCaptcha = () => {
    captchaWidget = window.turnstile.render('#captcha', {
      sitekey: CONFIG.TURNSTILE_SITEKEY, language: 'pt-br', theme: 'light',
      callback: (t) => { captchaToken = t; },
      'expired-callback': () => { captchaToken = ''; },
      'error-callback': () => { captchaToken = ''; }
    });
  };
  const sc = document.createElement('script');
  sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=aoCarregarCaptcha';
  sc.async = true; sc.defer = true;
  document.head.appendChild(sc);
}

function reiniciarCaptcha() {
  captchaToken = '';
  if (window.turnstile && captchaWidget !== null) window.turnstile.reset(captchaWidget);
}

/** Leva para a tela de entrada; depois de entrar, volta para onde estava (o termo em andamento continua na memória). */
function exigirEntrada(mensagem = '') {
  pinSessao = '';
  const atual = $('.tela.ativa');
  if (atual && atual.id !== 's-entrar') telaAposEntrar = atual.id;
  $('#erro-entrar').textContent = mensagem;
  $('#pin-entrar').value = '';
  $$('.tela').forEach((t) => t.classList.toggle('ativa', t.id === 's-entrar'));
  $('#indicador-fase').innerHTML = '';
  carregarCaptcha();
  reiniciarCaptcha();
  setTimeout(() => $('#pin-entrar').focus(), 50);
}

async function entrar() {
  const erro = $('#erro-entrar');
  erro.textContent = '';
  const pin = $('#pin-entrar').value;
  if (!pin) { erro.textContent = 'Digite o PIN da loja.'; return; }
  if (!CONFIG.RECEPTOR_URL) {
    // Modo local (demonstração sem receptor): PIN conferido aqui, nada sai do aparelho
    if (!CONFIG.PIN_LOCAL) { erro.textContent = 'Receptor não configurado para esta loja.'; return; }
    if (pin !== CONFIG.PIN_LOCAL) { erro.textContent = 'PIN incorreto.'; return; }
    pinSessao = 'local';
    $('#pin-entrar').value = '';
    const destino = telaAposEntrar || 's-inicio';
    telaAposEntrar = 's-inicio';
    $$('.tela').forEach((t) => t.classList.toggle('ativa', t.id === destino));
    return;
  }
  if (CONFIG.TURNSTILE_SITEKEY && !captchaToken) { erro.textContent = 'Aguarde a verificação de segurança terminar e tente de novo.'; return; }
  const btn = $('#btn-entrar');
  btn.disabled = true; btn.textContent = 'Entrando…';
  try {
    const r = await chamarReceptor({ acao: 'entrar', pin, captcha: captchaToken });
    if (!r.ok) { erro.textContent = r.mensagem || 'Não foi possível entrar.'; reiniciarCaptcha(); return; }
    pinSessao = r.sessao; // a sessão (não o PIN) fica só na memória desta página
    $('#pin-entrar').value = '';
    const destino = telaAposEntrar || 's-inicio';
    telaAposEntrar = 's-inicio';
    $$('.tela').forEach((t) => t.classList.toggle('ativa', t.id === destino));
    if (destino === 's-inicio' && location.hash === '#painel') $('#btn-abrir-painel').click();
  } catch (e) {
    erro.textContent = 'Sem conexão. Confira a internet e tente de novo.';
    reiniciarCaptcha();
  } finally {
    btn.disabled = false; btn.textContent = 'Entrar';
  }
}

/* ═════════════════════════════ LIGAÇÕES ═════════════════════════════ */

function iniciar() {
  montarFormularios();
  $('#btn-entrar').addEventListener('click', entrar);
  $('#pin-entrar').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
  if (!CONFIG.RECEPTOR_URL) {
    if (CONFIG.DEMO) $('#aviso-receptor').textContent = 'Demonstração sem receptor: o termo é preenchido e assinado normalmente, e o PDF é baixado neste aparelho. Nada é gravado no Drive.';
    $('#aviso-receptor').classList.remove('oculto');
  }
  carregarImagens().catch(() => { /* tenta de novo na hora do PDF */ });

  $$('[data-voltar]').forEach((b) => b.addEventListener('click', voltar));
  $$('[data-limpar]').forEach((b) => b.addEventListener('click', () => pads[b.dataset.limpar] && pads[b.dataset.limpar].clear()));

  $('#btn-novo').addEventListener('click', () => {
    estado = novoEstado();
    limparFormularios();
    registrarEvento('criado', '');
    historico.length = 0;
    historico.push('s-inicio');
    ir('s-aparelho', { empilhar: false });
  });
  $('#btn-abrir-historico').addEventListener('click', () => {
    ir('s-historico');
    mostrarEtapaHistorico();
  });
  $('#btn-entrar-hist').addEventListener('click', entrarHistorico);
  $('#pin-hist').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrarHistorico(); });
  $('#btn-hist-voltar').addEventListener('click', () => { historico.length = 0; ir('s-inicio', { empilhar: false }); });
  $('#btn-abrir-painel').addEventListener('click', () => {
    $('#painel-pin').classList.toggle('oculto', !!pinSessao);
    $('#painel-conteudo').classList.add('oculto');
    ir('s-painel');
    if (pinSessao) carregarPainel();
  });
  $('#btn-carregar-painel').addEventListener('click', carregarPainel);
  $('#pin-painel').addEventListener('keydown', (e) => { if (e.key === 'Enter') carregarPainel(); });
  $('#btn-atualizar-painel').addEventListener('click', carregarPainel);
  $('#filtro-tabela').addEventListener('input', renderizarTabela);
  $('#tabela-termos').addEventListener('change', async (e) => {
    const sel = e.target.closest('select[data-status-codigo]');
    if (!sel) return;
    const codigo = sel.dataset.statusCodigo, status = sel.value;
    const anterior = status === 'Incompleto' ? 'Finalizado' : 'Incompleto';
    if (status === 'Incompleto' && !confirm(`Marcar o termo ${codigo} como Incompleto? Ele sai da conta do painel (continua na planilha e pode voltar a Finalizado).`)) { sel.value = anterior; return; }
    sel.disabled = true;
    try {
      const r = await chamarReceptor({ acao: 'alterar_status', pin: pinSessao, codigo, status });
      if (!r.ok) throw new Error(r.mensagem || 'Não foi possível alterar.');
      await carregarPainel(); // recalcula números e gráficos sem a linha
    } catch (err) {
      sel.value = anterior;
      alert(`Não foi possível alterar o status: ${err.message}`);
    } finally {
      sel.disabled = false;
    }
  });
  $('#btn-painel-voltar').addEventListener('click', () => {
    // Ao sair, apaga da tela os dados de clientes da tabela
    linhasTabela = []; $('#tabela-termos').innerHTML = ''; $('#painel-conteudo').classList.add('oculto');
    historico.length = 0; ir('s-inicio', { empilhar: false });
  });
  $('#btn-buscar').addEventListener('click', buscarHistorico);
  $('#busca-hist').addEventListener('keydown', (e) => { if (e.key === 'Enter') buscarHistorico(); });

  $('#btn-aparelho-ok').addEventListener('click', () => {
    const tela = $('#s-aparelho'); lerTela(tela);
    if (!validarAparelho()) return focarPrimeiroErro(tela);
    ir('s-tradein');
  });
  $('#btn-tradein-ok').addEventListener('click', () => {
    const tela = $('#s-tradein'); lerTela(tela);
    if (!validarTradein()) return focarPrimeiroErro(tela);
    if (estado.dados.tradein.houve) {
      // Com troca, a seção V sai em branco no PDF
      estado.dados.preco = { pagamento: {} };
      irRevisao();
    } else {
      estado.dados.tradein = { houve: false, aparelho: {}, checklist: {}, pagamento: {} };
      ir('s-preco');
    }
  });
  $('#btn-preco-ok').addEventListener('click', () => {
    const tela = $('#s-preco'); lerTela(tela);
    if (!validarPreco()) return focarPrimeiroErro(tela);
    irRevisao();
  });
  $('#btn-entregar').addEventListener('click', () => {
    estado.travado = true;
    registrarEvento('entregue_ao_cliente', '');
    ir('s-entrega');
  });
  $('#btn-sou-cliente').addEventListener('click', () => { historico.length = 0; ir('s-cliente', { empilhar: false }); $('#c-nome').focus(); });

  $('#btn-cliente-ok').addEventListener('click', () => {
    const tela = $('#s-cliente'); lerTela(tela);
    if (!validarCliente()) return focarPrimeiroErro(tela);
    const c = estado.dados.comprador;
    c.endereco = enderecoCompleto(c);
    const jaTinha = estado.eventos.some((e) => e.evento === 'dados_do_cliente');
    registrarEvento('dados_do_cliente', jaTinha ? 'Dados corrigidos pelo cliente' : '');
    // Se o cliente corrigiu os dados, precisa ler e aceitar de novo
    estado.eventos = estado.eventos.filter((e) => !(jaTinha && (e.evento === 'leitura_ate_o_fim' || e.evento === 'aceites')));
    $$('.aceite input').forEach((i) => { i.checked = false; });
    ir('s-leitura');
    prepararLeitura();
  });
  $$('.aceite input').forEach((i) => i.addEventListener('change', atualizarBotaoLeitura));
  $('#btn-leitura-ok').addEventListener('click', () => {
    registrarEvento('aceites', $$('.aceite span').map((s) => s.textContent.replace(' Aviso de privacidade', '').trim()).join(' | '));
    historico.length = 0;
    ir('s-selfie', { empilhar: false });
  });

  $('#input-selfie').addEventListener('change', (e) => processarSelfie(e.target.files[0]));
  $('#btn-selfie-ok').addEventListener('click', () => {
    const s = estado.selfie;
    registrarEvento('selfie', `Foto pela câmera do aparelho, arquivo original sem compressão (${s.tipo}, ${s.largura}×${s.altura} px, ${Math.round(s.bytes / 1024)} KB); criado há ${s.idadeSeg} s; SHA-256 do original ${s.sha256}`);
    ir('s-assinatura-cliente', { empilhar: false });
  });

  $('#btn-assinatura-cliente-ok').addEventListener('click', async () => {
    if (!assinaturaValida('pad-cliente', '#erro-pad-cliente')) return;
    estado.assinaturas.cliente = await exportarAssinatura('pad-cliente');
    registrarEvento('assinatura_cliente', `${estado.assinaturas.cliente.tracos} traço(s)`);
    if (estado.remoto && estado.remoto.token) { enviarComoCliente(); return; }
    ir('s-devolver', { empilhar: false });
  });
  $('#btn-sou-loja').addEventListener('click', () => {
    const d = estado.dados;
    $('#resumo-loja').textContent = `${limpar(d.comprador.nome)} assinou o termo ${estado.codigo} (${limpar(d.aparelho.modelo)}). Assine para concluir.`;
    $('#cartao-pin').classList.toggle('oculto', !CONFIG.RECEPTOR_URL);
    ir('s-loja', { empilhar: false });
  });
  $('#btn-finalizar').addEventListener('click', finalizar);

  // Venda a distância
  $('#btn-enviar-link').addEventListener('click', () => {
    $('#link-pin').classList.toggle('oculto', false);
    $('#pin-link').closest('.campo').classList.toggle('oculto', !!pinSessao);
    $('#link-pronto').classList.add('oculto');
    $('#erro-link').textContent = '';
    ir('s-link');
  });
  $('#btn-gerar-link').addEventListener('click', gerarLink);
  $('#pin-link').addEventListener('keydown', (e) => { if (e.key === 'Enter') gerarLink(); });
  $('#btn-link-whats').addEventListener('click', () => window.open(`https://wa.me/?text=${encodeURIComponent(mensagemLink())}`, '_blank', 'noopener'));
  $('#btn-link-copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(linkGerado.url); $('#btn-link-copiar').textContent = 'Copiado!'; }
    catch (e) { $('#link-url').select(); }
  });
  $('#btn-link-fim').addEventListener('click', () => { linkGerado = null; $('#link-url').value = ''; historico.length = 0; ir('s-inicio', { empilhar: false }); });
  $('#btn-remoto-reenviar').addEventListener('click', enviarComoCliente);

  $('#btn-abrir-pendentes').addEventListener('click', () => {
    ir('s-pendentes');
    if (pinSessao) { $('#pend-pin').classList.add('oculto'); entrarPendentes(); } else mostrarPinPendentes();
  });
  $('#btn-entrar-pend').addEventListener('click', entrarPendentes);
  $('#pin-pend').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrarPendentes(); });
  $('#btn-pend-atualizar').addEventListener('click', () => { if (pinSessao) entrarPendentes(); else mostrarPinPendentes(); });
  $('#btn-pend-voltar').addEventListener('click', () => { $('#pend-lista').innerHTML = ''; historico.length = 0; ir('s-inicio', { empilhar: false }); });
  $('#pend-lista').addEventListener('click', (e) => {
    const a = e.target.closest('[data-abrir-pend]'); if (a) abrirPendente(a.dataset.abrirPend);
    const c = e.target.closest('[data-cancelar-pend]'); if (c) cancelarPendente(c.dataset.cancelarPend);
  });
  $('#btn-pend-cancelar').addEventListener('click', () => cancelarPendente(estado.codigo));
  $('#btn-pend-assinar').addEventListener('click', () => $('#btn-sou-loja').click());

  $('#btn-enviar-cliente').addEventListener('click', enviarAoCliente);
  $('#btn-baixar-contingencia').addEventListener('click', baixarPdf);
  $('#btn-reenviar-drive').addEventListener('click', () => {
    if (!pinSessao) { exigirEntrada('Entre de novo para gravar o termo no Drive.'); return; }
    enviarAoDrive();
  });
  $('#btn-novo-termo').addEventListener('click', () => {
    if (estado && !estado.resultadoDrive && CONFIG.RECEPTOR_URL && !confirm('Este termo ainda não foi gravado no Drive. Começar outro mesmo assim? O PDF baixado continua no aparelho.')) return;
    estado = null; historico.length = 0;
    ir('s-inicio', { empilhar: false });
  });

  // Reajusta os quadros de assinatura se o tablet girar
  window.addEventListener('resize', () => {
    const ativa = $('.tela.ativa');
    if (ativa && ativa.id === 's-assinatura-cliente') prepararPad('pad-cliente');
    if (ativa && ativa.id === 's-loja') prepararPad('pad-loja');
  });

  // Nada fica salvo no aparelho: avisa antes de fechar com um termo em andamento
  window.addEventListener('beforeunload', (e) => {
    if (estado && !(estado.resultadoDrive || (!CONFIG.RECEPTOR_URL && estado.pdf))) { e.preventDefault(); e.returnValue = ''; }
  });
}

// Link direto para o painel: iphone.underlinelab.com.br/<loja>/#painel
function abrirPeloEndereco() {
  // Cliente com link a distância: não passa pela entrada da loja (o link de uso único é a autorização)
  if (location.hash.startsWith(PREFIXO_LINK)) { abrirComoCliente(location.hash.slice(PREFIXO_LINK.length)); return; }
  // Todo o resto exige o PIN da loja (o #painel abre depois de entrar)
  exigirEntrada();
}

function irRevisao() {
  renderizarTermoHtml($('#termo-revisao'), montarTermo(estado));
  $('#termo-revisao').scrollTop = 0;
  ir('s-revisao');
}

iniciar();
abrirPeloEndereco();
