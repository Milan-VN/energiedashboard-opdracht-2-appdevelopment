// app.js — Energiedashboard (oefening 2)
// Opbouw volgens de cursus "PWA - UX & IoT" → "Overzicht: de opbouw van app.js"

import { bewaarMeting, haalMetingen, luisterNaarNieuweMetingen } from './db.js';


// =====================================================================
// 1. HULPFUNCTIES — toonMelding(), zetLaden()   (cursus 2.2)
// =====================================================================

let toastTimer;

function toonMelding(tekst, type = 'info') {
  const toast = document.getElementById('toast');
  toast.textContent = tekst;
  toast.className = `toast show ${type}`;   // type: 'info', 'succes' of 'fout'

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
}

function zetLaden(knop, bezig) {
  knop.disabled = bezig;                    // niet twee keer klikken
  knop.classList.toggle('loading', bezig);  // spinner tonen/verbergen
}


// =====================================================================
// 2. SERVICE WORKER + INSTALLATIE   (oefening 1)
// =====================================================================

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js')
    .then(() => console.log('Service Worker geregistreerd'))
    .catch((err) => console.error('Fout bij registreren Service Worker:', err));
}

// ----- Installatieknop (Android / desktop) -----
let installPrompt = null;
const installBtn = document.getElementById('installBtn');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // standaard pop-up tegenhouden
  installPrompt = e;           // event bijhouden voor later
  installBtn.hidden = false;   // onze eigen knop tonen
});

installBtn.addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();                          // installatievenster tonen
  const { outcome } = await installPrompt.userChoice;
  console.log('Keuze gebruiker:', outcome);        // 'accepted' of 'dismissed'
  installPrompt = null;                            // event kan maar 1 keer gebruikt worden
  installBtn.hidden = true;
});

// Knop ook verbergen als de app via het browsermenu geïnstalleerd wordt
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  installBtn.hidden = true;
});

// ----- Uitleg voor iPhone -----
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = window.navigator.standalone === true;

if (isIOS && !isStandalone) {
  document.getElementById('iosTip').hidden = false;
}


// =====================================================================
// 3. ONLINE / OFFLINE   (oefening 1)
// =====================================================================

const statusEl = document.getElementById('status');

// Past de badge aan volgens de huidige verbinding
function toonStatus() {
  if (navigator.onLine) {
    statusEl.textContent = 'online';
    statusEl.classList.add('online');
  } else {
    statusEl.textContent = 'offline';
    statusEl.classList.remove('online');
  }
}

toonStatus();                                   // beginstatus bij het laden
window.addEventListener('online', toonStatus);  // verbinding terug
window.addEventListener('offline', toonStatus); // verbinding weg


// =====================================================================
// 4. NAVIGATIE — toonView(), router()   (cursus 2.3)
//    (router() zelf wordt helemaal onderaan opgeroepen)
// =====================================================================

function toonView(naam) {
  // alle views verbergen, de gekozen tonen
  document.querySelectorAll('.view').forEach((v) => {
    v.hidden = v.id !== naam;
  });

  // actieve tab markeren
  document.querySelectorAll('.bottom-nav a').forEach((a) => {
    a.classList.toggle('active', a.dataset.view === naam);
  });

  // data laden als je naar historiek gaat
  if (naam === 'historiek') laadMetingen();
}

function router() {
  const naam = location.hash.replace('#', '') || 'dashboard';
  toonView(naam);
}


// =====================================================================
// 5. INSTELLINGEN — localStorage   (cursus 2.4)
// =====================================================================

// ---- Velden invullen met wat al bewaard is (stap A) ----
const naamInput = document.getElementById('naamInput');
naamInput.value = localStorage.getItem('mqttNaam') ?? '';

const prijsInput = document.getElementById('prijsInput');
prijsInput.value = localStorage.getItem('prijsPerKWh') ?? '';

const grensInput = document.getElementById('grensInput');
grensInput.value = localStorage.getItem('grens') ?? '';

// ---- Klik op Bewaren: controleren en bewaren (stap B) ----
document.getElementById('bewaarBtn').addEventListener('click', () => {
  // ---- Naam controleren ----
  const nieuweNaam = naamInput.value.trim();
  if (nieuweNaam === '') {
    toonMelding('Geef een naam in', 'fout');
    return;
  }

  // ---- Prijs per kWh controleren ----
  const prijsTekst = prijsInput.value.trim();          // spaties weghalen
  const prijs = parseFloat(prijsTekst);                // tekst → getal

  if (prijsTekst === '' || Number.isNaN(prijs) || prijs <= 0) {
    toonMelding('Geef een geldige prijs in', 'fout');
    return;
  }

  // ---- Grens (W) controleren ----
  const grensTekst = grensInput.value.trim();          // spaties weghalen
  const grens = parseFloat(grensTekst);                // tekst → getal

  if (grensTekst === '' || Number.isNaN(grens) || grens <= 0) {
    toonMelding('Geef een geldige grens in', 'fout');
    return;
  }

  // ---- Alles geldig: bewaren ----
  localStorage.setItem('prijsPerKWh', prijs);
  localStorage.setItem('grens', grens);
  localStorage.setItem('mqttNaam', nieuweNaam);
  toonMelding('Bewaard ✔ — app herstart…', 'succes');
  setTimeout(() => location.reload(), 1000); // MQTT opnieuw verbinden met het nieuwe topic
});


// =====================================================================
// 6. MQTT — verbinden, ontvangen, versturen    (cursus 2.5)
// =====================================================================

// ---------- MQTT: verbinden ----------
const naam   = localStorage.getItem('mqttNaam') || 'demo';
const BASIS  = `vives/iot/${naam}`;
const BROKER = 'wss://broker.hivemq.com:8884/mqtt';

// Instellingen voor het scenario (stap C) — standaardwaarde als er nog niets bewaard is
const prijsKwh = Number(localStorage.getItem('prijsPerKWh')) || 0.35;
const grensW   = Number(localStorage.getItem('grens'))       || 3000;

const mqttStatusEl = document.getElementById('mqttStatus');
const stekkerBtn   = document.getElementById('stekkerBtn');

function zetMqttStatus(tekst, ok) {
  mqttStatusEl.textContent = `MQTT: ${tekst}`;
  mqttStatusEl.classList.toggle('ok', ok);
  mqttStatusEl.classList.toggle('nok', !ok);
  stekkerBtn.disabled = !ok;         // stekker enkel bedienbaar als we verbonden zijn
}

const client = mqtt.connect(BROKER, {
  clientId: 'pwa_' + Math.random().toString(16).slice(2, 8), // uniek per toestel
  reconnectPeriod: 2000,                                    // automatisch opnieuw verbinden
});

client.on('connect', () => {
  console.log('Verbonden met broker, topic:', `${BASIS}/#`);
  zetMqttStatus('verbonden', true);
  client.subscribe(`${BASIS}/#`);   // alles onder vives/iot/<naam>/
});

client.on('reconnect', () => zetMqttStatus('opnieuw verbinden…', false));
client.on('offline',   () => zetMqttStatus('offline', false));
client.on('error', (err) => {
  console.error('MQTT-fout:', err);
  zetMqttStatus('fout', false);
});

// ---------- MQTT: ontvangen ----------
client.on('message', (topic, payload) => {
  verwerkBericht(topic, payload.toString());
});

let dagtotaal = 0;   // kWh vandaag

let vorigeTijd = null;   // tijdstip van het vorige bericht (ms)
let stekkerAan = false;   // huidige toestand van de slimme stekker

function verwerkBericht(topic, tekst) {
  console.log(`${topic} : ${tekst}`);

  if (topic === `${BASIS}/energie`) {
    // 1. JSON omzetten — kapotte JSON mag de app niet laten crashen
    let data;
    try {
      data = JSON.parse(tekst);
    } catch (err) {
      console.warn('Kapotte JSON genegeerd:', tekst);
      return;
    }
    if (!data) return;

    // 2. getallen eruit halen en controleren
    const verbruik  = Number(data.verbruik);
    const opbrengst = Number(data.opbrengst);
    if (Number.isNaN(verbruik) || Number.isNaN(opbrengst)) return;

    // 3. berekenen: netto = verbruik − opbrengst
    const netvermogen = verbruik - opbrengst;

    // 3b. dagtotaal: energie (kWh) = vermogen (W) × tijd (h) / 1000
    const nu = Date.now();
    if (vorigeTijd !== null) {
      const uren = (nu - vorigeTijd) / 3_600_000;     // ms → uur
      dagtotaal += verbruik * uren / 1000;
    }
    vorigeTijd = nu;

    // 3c. kost vandaag
    const kost = dagtotaal * prijsKwh;

    // 4. tonen via toonData()
    toonData({
      verbruik: verbruik,
      opbrengst: opbrengst,
      dagtotaal: dagtotaal,
      kost: kost,                   
      netvermogen: netvermogen,
      terugleveren: netvermogen < 0
    });

    // 5. bewaren in Supabase (max. 1 per sensor per 30 s, zonder await)
    bewaarIndienNodig('verbruik', verbruik);
    bewaarIndienNodig('opbrengst', opbrengst);
  }

  // ---- Stekkerstatus (we ontvangen ook ons eigen commando terug) ----
  if (topic === `${BASIS}/stekker`) {
    stekkerAan = tekst === 'on';
    stekkerBtn.textContent = stekkerAan ? 'Stekker uit' : 'Stekker aan';
    document.getElementById('stekkerStatus').textContent = stekkerAan ? 'aan' : 'uit';
    document.getElementById('stekkerKaart').classList.toggle('stekker-aan', stekkerAan);
  }
}

// ---------- MQTT: versturen ----------
stekkerBtn.addEventListener('click', schakelStekker);

function schakelStekker() {
  if (!client.connected) {
    toonMelding('Niet verbonden met de broker', 'fout');
    return;
  }

  zetLaden(stekkerBtn, true);                          // laden tonen
  const nieuw = stekkerAan ? 'off' : 'on';           // omgekeerde van nu

  client.publish(`${BASIS}/stekker`, nieuw, { qos: 1, retain: true }, (err) => {
    zetLaden(stekkerBtn, false);                        // laden uitzetten
    if (err) toonMelding('Versturen mislukt', 'fout');
    else     toonMelding(`Stekker ${nieuw === 'on' ? 'aan' : 'uit'}`, 'succes');
  });
}


// ---------- Data tonen op de pagina (oefening 1) ----------
function toonData(data) {
  document.getElementById('verbruik').textContent = data.verbruik;
  document.getElementById('opbrengst').textContent = data.opbrengst;
  document.getElementById('dagtotaal').textContent = data.dagtotaal.toFixed(2);
  document.getElementById('kost').textContent = data.kost.toFixed(2);
  document.getElementById('prijsInfo').textContent = prijsKwh.toFixed(2);

  // ---- "Wachten op sensordata…" verbergen: er is nu data ----
  document.getElementById('dashboardMelding').hidden = true;

  // ---- Waarschuwing bij hoog verbruik ----
  const waarschuwing = document.getElementById('waarschuwing');
  const verbruikKaart = document.getElementById('verbruikKaart');

  if (data.verbruik > grensW) {
    waarschuwing.hidden = false;                                         // balk tonen
    document.getElementById('waarschuwingWaarde').textContent = data.verbruik;
    verbruikKaart.classList.add('alarm');                                // kaart rood
  } else {
    waarschuwing.hidden = true;                                         // balk verbergen
    verbruikKaart.classList.remove('alarm');                              // rood weghalen
  }

  // Netvermogen altijd positief tonen; de tekst zegt de richting
  document.getElementById('netvermogen').textContent = Math.abs(data.netvermogen);

  const netKaart = document.getElementById('netKaart');
  const richting = document.getElementById('richting');

  if (data.terugleveren) {
    richting.textContent = '⬆ Terugleveren aan het net';
    netKaart.classList.add('terugleveren');
    netKaart.classList.remove('afnemen');
  } else {
    richting.textContent = '⬇ Afnemen van het net';
    netKaart.classList.add('afnemen');
    netKaart.classList.remove('terugleveren');
  }

  // Tijdstip van de laatste update
  document.getElementById('tijd').textContent = new Date().toLocaleTimeString('nl-BE');
}


// =====================================================================
// 7. SUPABASE — bewaarIndienNodig()   (cursus 2.6)
// =====================================================================

const BEWAAR_INTERVAL_MS = 30_000;
const laatstBewaard = {};          // bv. { verbruik: 1732960000000, opbrengst: 1732960005000 }

async function bewaarIndienNodig(sensor, waarde) {
  const nu = Date.now();
  if (nu - (laatstBewaard[sensor] ?? 0) < BEWAAR_INTERVAL_MS) return; // te snel → overslaan
  laatstBewaard[sensor] = nu;

  try {
    await bewaarMeting(sensor, waarde);
    console.log('Bewaard in Supabase:', sensor, waarde);
  } catch (err) {
    console.error('Bewaren mislukt:', err);
    toonMelding('Meting kon niet bewaard worden', 'fout');
  }
}


// =====================================================================
// 8. HISTORIEK — laadMetingen(), realtime   (cursus 2.7)
// =====================================================================

const lijst = document.getElementById('metingenLijst');

// Eenheid per sensor, voor de historiek
const EENHEDEN = { verbruik: 'W', opbrengst: 'W' };

function metingNaarHTML(m) {
  const tijd = new Date(m.created_at).toLocaleTimeString('nl-BE');
  const eenheid = EENHEDEN[m.sensor] ?? '';
  return `<li><strong>${m.sensor}</strong> ${m.waarde} ${eenheid} <small>${tijd}</small></li>`;
}

async function laadMetingen() {
  lijst.innerHTML = '<li class="melding">Laden…</li>';       // 1. laden

  try {
    const metingen = await haalMetingen();

    if (metingen.length === 0) {                              // 2. leeg
      lijst.innerHTML = '<li class="melding">Nog geen metingen. Ze verschijnen hier zodra de sensor data stuurt.</li>';
      return;
    }

    lijst.innerHTML = metingen.map(metingNaarHTML).join('');  // 3. succes
  } catch (err) {
    console.error(err);                                         // 4. fout
    lijst.innerHTML = `
      <li class="melding fout">
        Kon de metingen niet laden.
        <button class="btn" id="opnieuwBtn">Opnieuw proberen</button>
      </li>`;
    document.getElementById('opnieuwBtn').addEventListener('click', laadMetingen);
  }
}

// Realtime: nieuwe metingen bovenaan toevoegen zonder te herladen
luisterNaarNieuweMetingen((m) => {
  lijst.querySelector('.melding')?.remove();                  // "laden"/"leeg"/"fout"-melding weghalen
  lijst.insertAdjacentHTML('afterbegin', metingNaarHTML(m));
  while (lijst.children.length > 20) lijst.lastElementChild.remove(); // max. 20 tonen
});


// =====================================================================
// STARTEN — router() onderaan, na alle functies en variabelen
// =====================================================================

window.addEventListener('hashchange', router);
router(); // bij opstart
