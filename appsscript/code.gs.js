const LOG_SHEET_ID = '1lDGWFPMXcD7K1nABeLdjVNDDm00QRiVjyuekwqYae7k';

function emailOk_() {
  const email = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  return /^[^@\s=]+@contaazul\.com$/.test(email) ? email : '';
}

function doGet() {
  const email = emailOk_();
  if (!email) return HtmlService.createHtmlOutput('Acesso restrito a @contaazul.com.');
  const when = new Date();
  const page = HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Java × Go | Benchmark transacional')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  registrarAcesso_(when, email);
  return page;
}

function registrarAcesso_(when, email) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const sheet = SpreadsheetApp.openById(LOG_SHEET_ID).getSheetByName('Acessos');
    if (!sheet) throw new Error('Aba Acessos ausente.');
    if (!sheet.getLastRow()) sheet.appendRow(['Data/hora', 'Usuário (e-mail)']);
    sheet.appendRow([when, email]);
    sheet.getRange(sheet.getLastRow(), 1).setNumberFormat('dd/MM/yyyy HH:mm:ss');
    SpreadsheetApp.flush();
  } catch (err) {
    console.error('Falha ao registrar o acesso ao benchmark: ' + err.message);
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

// Verificação manual no editor, sem inserir um evento de acesso.
function verificarConfiguracao_() {
  const book = SpreadsheetApp.openById(LOG_SHEET_ID);
  const sheet = book.getSheetByName('Acessos');
  if (!sheet || book.getSpreadsheetTimeZone() !== Session.getScriptTimeZone() ||
      !emailOk_() || sheet.getRange('A1:B1').getValues()[0].join('|') !== 'Data/hora|Usuário (e-mail)') {
    throw new Error('Confira a sessão, o fuso e o cabeçalho da aba Acessos.');
  }
  console.log('Configuração verificada.');
}
