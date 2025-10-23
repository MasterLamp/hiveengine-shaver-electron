const { ipcRenderer } = require('electron');
const path = require('path');
const fs = require('fs');
const Convert = require('ansi-to-html');
const convert = new Convert({ newline: true, fg: '#ddd', bg: '#000' });

const tabsContainer = document.getElementById('tabs');
const addTabBtn = document.getElementById('addTab');
const configView = document.getElementById('configContainer');
const configTab = document.getElementById('configTab');

const MAX_TASK_LOG_LINES = 1000;
const MAX_GLOBAL_LOG_LINES = 10000;

const tabs = new Map();
const taskLogs = new Map(); // key = taskId, value = array of log lines
let globalLogs = [];
const logs = new Map();
const states = new Map();
const RANGE_PATH = path.join(__dirname, '../hiveengine-tracker/token_ranges.json');
const DEFAULT_SCRIPT_PATH = "../hiveengine-tracker/trackorders.py";

function activateTab(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  if (view === 'config') {
    configView.classList.add('active');
    configTab.classList.add('active');
  } else {
    taskView.classList.add('active');
    addTabBtn.classList.add('active');
  }
}

configTab.addEventListener('click', () => activateTab('config'));
addTabBtn.addEventListener('click', () => activateTab('tasks'));

// Tab switching
tabsContainer.addEventListener('click', e => {
  console.log(e)
  const tab = e.target.closest('.tab');
  if (!tab || tab.id === 'addTab' || tab.id === 'configTab') return;
  const target = tab.dataset.tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  tab.classList.add('active');
  document.getElementById(target).classList.add('active');
});

// Add new task tab
addTabBtn.addEventListener('click', () => {
  const uid = 'task_' + Date.now();
  createTaskTab(uid);
});

function createTaskTab(uid) {
  // Tab
  const tab = document.createElement('div');
  tab.className = 'tab';
  tab.dataset.tab = uid;
  tab.innerHTML = `<span class="indicator">🔴</span> <span>New Task</span>`;
  tabsContainer.insertBefore(tab, addTabBtn);
  tabs.set(uid, tab);

  // View
  const view = document.createElement('div');
  view.id = uid;
  view.className = 'view';
  view.innerHTML = `
    <div class="controls">
      <div><label>Name: </label><input id="name-${uid}" placeholder="Task name"></div>
      <div><label>Script path: </label><input id="path-${uid}" value="${DEFAULT_SCRIPT_PATH}"></div>
      <div><label>Args: </label><input id="args-${uid}" placeholder="e.g. --debug true"></div>
      <button onclick="startProcess('${uid}')">Start</button>
      <button class="stop" onclick="stopProcess('${uid}')">Stop</button>
    </div>
    <div id="log-${uid}" class="log"></div>
  `;
  document.getElementById('container').appendChild(view);
  logs.set(uid, view.querySelector(`#log-${uid}`));
  states.set(uid, 'stopped');

  // Activate new tab
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  tab.classList.add('active');
  view.classList.add('active');
}

// Start/Stop processes
window.startProcess = (uid) => {
  const nameInput = document.getElementById(`name-${uid}`);
  const pathInput = document.getElementById(`path-${uid}`);
  const argsInput = document.getElementById(`args-${uid}`);
  const name = nameInput.value.trim();
  const path = pathInput.value.trim();
  const args = argsInput.value.trim();

  if (!name || !path) { alert("Please enter name and path."); return; }

  const tab = tabs.get(uid);
  tab.querySelector('span:nth-child(2)').textContent = name;

  ipcRenderer.send('start-python', { name, path, args });
  setState(uid, 'running');
  log(uid, convert.toHtml(`▶️ Started ${name} ${args ? `with args: ${args}` : ''}`));
};

window.stopProcess = (uid) => {
  const tab = tabs.get(uid);
  const name = tab.querySelector('span:nth-child(2)').textContent;
  ipcRenderer.send('stop-python', name);
  setState(uid, 'stopped');
  log(uid, convert.toHtml(`⏹️ Stopped ${name}`));
};

function setState(uid, state) {
  const tab = tabs.get(uid);
  if (tab) tab.querySelector('.indicator').textContent = state === 'running' ? '🟢' : '🔴';
  states.set(uid, state);
}

// Log handling
ipcRenderer.on('python-log', (event, { name, data, type }) => {
  for (let [uid, tab] of tabs) {
    if (tab.querySelector('span:nth-child(2)').textContent === name) {
      log(uid, convert.toHtml(data));
      break;
    }
  }
});

function log(uid, html) {
  const box = logs.get(uid);
  const globalBox = document.getElementById('log-global');
  if (!taskLogs.has(uid)) taskLogs.set(uid, []);
  const lines = taskLogs.get(uid);
  lines.push(html);
  globalLogs.push(`[${uid}] ${html}`);
  if (box) appendHtml(box, html);
  appendHtml(globalBox, `[${uid}] ${html}`);
}

function appendHtml(box, html) {
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 5;
  const div = document.createElement('div');
  div.innerHTML = html;
  box.appendChild(div);
  if (atBottom) box.scrollTop = box.scrollHeight;
}

// Auto scroll on window resize
window.addEventListener('resize', () => {
  logs.forEach(box => {
    box.scrollTop = box.scrollHeight;
  });
});

// ============ CONFIG EDITOR ============
const pairsDiv = document.getElementById('pairs');
const addPairBtn = document.getElementById('addPair');
const saveBtn = document.getElementById('save');

let data = [];

function loadConfig() {
  try {
    const raw = fs.readFileSync(RANGE_PATH, 'utf8');
    data = JSON.parse(raw);
  } catch (e) {
    console.error('Failed to load config:', e);
    data = [];
  }
  renderConfig();
}

function renderConfig() {
  pairsDiv.innerHTML = '';
  data.forEach((pairObj, idx) => {
    const pairDiv = document.createElement('div');
    pairDiv.className = 'pair';
    pairDiv.innerHTML = `
      <h3>
        <input type="text" value="${pairObj.pair}" placeholder="Token Pair">
        <button onclick="removePair(${idx})">🗑️</button>
      </h3>
      <div id="ranges-${idx}"></div>
      <button onclick="addRange(${idx})">＋ Add Range</button>
    `;
    pairsDiv.appendChild(pairDiv);

    const rangesDiv = pairDiv.querySelector(`#ranges-${idx}`);
    pairObj.ranges.forEach((r, rIdx) => {
      const rangeDiv = document.createElement('div');
      rangeDiv.className = 'range';
      rangeDiv.innerHTML = `
        <input type="number" step="0.00000001" value="${r.price}" placeholder="price">
        <input type="number" step="1" value="${r.percent}" placeholder="percent">
        <button onclick="removeRange(${idx}, ${rIdx})">🗑️</button>
      `;
      rangesDiv.appendChild(rangeDiv);
    });
  });
}

window.addRange = (idx) => {
  data[idx].ranges.push({ price: 0, percent: 0 });
  renderConfig();
};

window.removeRange = (pIdx, rIdx) => {
  data[pIdx].ranges.splice(rIdx, 1);
  renderConfig();
};

window.removePair = (idx) => {
  data.splice(idx, 1);
  renderConfig();
};

addPairBtn.addEventListener('click', () => {
  data.push({ pair: '', ranges: [] });
  renderConfig();
});

saveBtn.addEventListener('click', () => {
  const pairs = document.querySelectorAll('.pair');
  data = Array.from(pairs).map(pairDiv => {
    const pairInput = pairDiv.querySelector('input[type=text]');
    const rangeRows = pairDiv.querySelectorAll('.range');
    const ranges = Array.from(rangeRows).map(r => {
      const [price, percent] = r.querySelectorAll('input');
      return {
        price: parseFloat(price.value),
        percent: parseFloat(percent.value)
      };
    });
    return { pair: pairInput.value.trim(), ranges };
  });
  fs.writeFileSync(RANGE_PATH, JSON.stringify(data, null, 2));
  alert('✅ Saved!');
});

// ============ LOAD CONFIG ON START ============
loadConfig();