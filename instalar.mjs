import { remote } from 'webdriverio'
import { mkdirSync, writeFileSync } from 'node:fs'

const url = process.env.URL_A_TESTAR
if (!/^https:\/\//.test(url || '')) throw new Error('Falta um endereço https')
const nome = process.env.NOME || 'teste'
const pasta = `resultados/${nome}`
mkdirSync(pasta, { recursive: true })
const SPRING = 'com.apple.springboard'
const SAFARI = 'com.apple.mobilesafari'
const espera = ms => new Promise(r => setTimeout(r, ms))
const registo = { url, passos: [] }
const guarda = () => writeFileSync(`${pasta}/registo.json`, JSON.stringify(registo, null, 2))

const d = await remote({
  hostname: '127.0.0.1', port: 4723, logLevel: 'warn', connectionRetryTimeout: 1800000, connectionRetryCount: 0,
  capabilities: {
    platformName: 'iOS', 'appium:automationName': 'XCUITest', 'appium:udid': process.env.UDID,
    'appium:bundleId': SAFARI, 'appium:noReset': true, 'appium:newCommandTimeout': 600,
    'appium:wdaLaunchTimeout': 1500000, 'appium:wdaConnectionTimeout': 1500000, 'appium:simulatorStartupTimeout': 600000,
  },
})

let n = 0
async function foto(passo) {
  n += 1
  const f = `${String(n).padStart(2, '0')}-${passo}`
  await d.saveScreenshot(`${pasta}/${f}.png`)
  try { writeFileSync(`${pasta}/${f}.xml`, await d.getPageSource()) } catch (e) { registo.passos.push(`sem árvore em ${f}`) }
  registo.passos.push(f); guarda(); console.log('passo', f)
}
const pred = p => d.$(`-ios predicate string:${p}`)
async function toca(p, ms = 15000) {
  const e = await pred(p)
  await e.waitForExist({ timeout: ms })
  await e.click()
}
async function existe(p, ms = 3000) {
  try { await (await pred(p)).waitForExist({ timeout: ms }); return true } catch { return false }
}
const DO_IPHONE = new Set(['Maps', 'Calendar', 'Photos', 'Reminders', 'News', 'Health', 'Wallet', 'Settings', 'Fitness', 'Watch', 'Contacts', 'Files', 'Preview',
  'Utilities', 'WebDriverAgentRunner-Runner', 'Passwords', 'Shortcuts', 'Safari', 'Messages', 'Games', 'Camera', 'Clock', 'Weather', 'Notes', 'Tips', 'Freeform', 'Journal'])
const limpo = x => String(x || '').replace(/[\u200e\u200f]/g, '').trim()
async function icones() {
  await d.updateSettings({ defaultActiveApplication: SPRING })
  const l = await d.$$('-ios class chain:**/XCUIElementTypeIcon')
  const r = []
  for (const i of l) r.push(await i.getAttribute('name'))
  return r
}

try {
  await d.execute('mobile: pressButton', { name: 'home' }); await espera(2000)
  const antes = await icones()
  await d.updateSettings({ defaultActiveApplication: 'auto' })
  await d.execute('mobile: deepLink', { url, bundleId: SAFARI }); await espera(45000)
  for (const b of ['Continue', 'Not Now', 'Close']) if (await existe(`type == "XCUIElementTypeButton" AND label == "${b}"`, 1500)) await toca(`type == "XCUIElementTypeButton" AND label == "${b}"`)
  await foto('safari')

  const partilhar = 'name == "ShareButton" OR (type == "XCUIElementTypeButton" AND label == "Share")'
  if (!(await existe(partilhar, 5000))) {
    await toca('name IN {"MoreMenuButton","PageMenuButton"} OR (type == "XCUIElementTypeButton" AND label IN {"More","Page Menu"})')
    await espera(1500)
  }
  await toca(partilhar)
  // Nas máquinas lentas a folha de partilha abre vazia durante minutos: espera pelo conteúdo.
  if (!(await existe('label IN {"Add to Home Screen","Copy","Add to Reading List","Add Bookmark","View More"}', 240000))) registo.passos.push('a folha de partilha não carregou em 4 minutos')
  await espera(3000); await foto('partilhar')
  const ecra = 'label == "Add to Home Screen"'
  for (let i = 0; i < 5 && !(await (await pred(ecra)).isDisplayed().catch(() => false)); i++) {
    await d.execute('mobile: swipe', { direction: 'up' }); await espera(1200)
  }
  await toca(ecra); await espera(15000); await foto('adicionar')
  const campo = await d.$('-ios class chain:**/XCUIElementTypeTextField')
  if (await campo.isExisting()) registo.nomeProposto = await campo.getAttribute('value')
  const adicionar = await pred('type == "XCUIElementTypeButton" AND label == "Add"')
  await adicionar.waitForEnabled({ timeout: 60000 }); await adicionar.click(); await espera(6000)

  await d.execute('mobile: pressButton', { name: 'home' }); await espera(3000)
  registo.iconeNovo = []
  for (let i = 0; i < 15 && !registo.iconeNovo.length; i++) {
    registo.iconeNovo = (await icones()).filter(x => limpo(x) && !antes.includes(x) && !DO_IPHONE.has(limpo(x)))
    if (!registo.iconeNovo.length) await espera(3000)
  }
  await foto('ecra-principal')
  if (!registo.iconeNovo.length) throw new Error('Não apareceu nenhum ícone novo')

  const nomeIcone = registo.iconeNovo[0].replace(/"/g, '\\"')
  await toca(`type == "XCUIElementTypeIcon" AND name == "${nomeIcone}"`); await espera(20000)
  await d.updateSettings({ defaultActiveApplication: 'auto' })
  await foto('app-aberta')
  registo.appAberta = await d.execute('mobile: activeAppInfo').catch(() => null)
  if (registo.appAberta?.bundleId === SPRING) throw new Error('Tocou-se no ícone e a app não abriu')
  const botoes = await d.$$('-ios class chain:**/XCUIElementTypeButton')
  registo.botoes = []
  for (const b of botoes.slice(0, 30)) registo.botoes.push(await b.getAttribute('label'))
  const textos = await d.$$('-ios class chain:**/XCUIElementTypeStaticText')
  registo.textos = []
  for (const t of textos.slice(0, 40)) registo.textos.push(await t.getAttribute('label'))
  registo.instalou = true
} catch (e) {
  registo.erro = String(e.message || e).slice(0, 500)
  await foto('erro').catch(() => {})
  process.exitCode = 1
} finally {
  guarda(); console.log(JSON.stringify(registo, null, 2))
  await d.deleteSession().catch(() => {})
}
