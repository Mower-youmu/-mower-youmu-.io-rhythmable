// キャンバスのセットアップ
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// ゲームの変数
const scale = 1;
let noteSpeed = 3;
const noteWidth = 95;
const noteHeight = 10;
const scaledNoteHeight = noteHeight;
const judgmentLineY = canvas.height - 100;
let score = 0;
const notes = [];
let lastNoteTime = 0;
let noteInterval = (60 / 120) * 1000 / 4; 

// 譜面データとインデックス
let NOTE_PATTERNS = []; 
let currentNoteIndex = 0; 
let chartLoaded = false; 

// 状態管理フラグ
let isResetting = false; 
let isPaused = false;    
let pauseStartTime = 0;  

// 判定カウント
let pCount = 0;
let bCount = 0;
let gCount = 0;
let mCount = 0;
let fastCount = 0; 
let lateCount = 0; 
let totalJudgments = 0;
let totalAccuracy = 0;

// ガイド音の設定
let isGuideSoundEnabled = false;

// レーンとキーの定義
const LANE_COUNT = 4;
const LANE_KEYS = ['d', 'f', 'j', 'k'];
const LANE_CENTERS = [
    canvas.width * (1/8), 
    canvas.width * (3/8), 
    canvas.width * (5/8), 
    canvas.width * (7/8)
];
const LANE_WIDTH = canvas.width / LANE_COUNT;

// 1フレームあたりの移動距離と許容フレーム
const frameRate = 60;
const missFrames = 6;
const epsilon = 0.001;

// 判定に使うキーを定義
const validKeys = LANE_KEYS; 

// キーが押されている状態を管理するオブジェクト
const keysPressed = {};

// オーディオコンテキストの初期化
const audioContext = new (window.AudioContext || window.webkitAudioContext)();

// UI要素の取得
let speedInput = document.getElementById('speedInput');
let speedValueSpan = document.getElementById('speedValue');
let bpmInput = document.getElementById('bpmInput');
let bpmValueSpan = document.getElementById('bpmValue');
let guideSoundCheckbox = document.getElementById('guideSoundCheckbox');
let scoreSpan = document.getElementById('score');
let pCountSpan = document.getElementById('jcCount'); 
let bCountSpan = document.getElementById('jCount');
let gCountSpan = document.getElementById('aCount');
let mCountSpanOriginal = document.getElementById('mCount'); 
let resetBtn = document.getElementById('resetBtn');

// --- エディタ関連のDOM要素 ---
let container = document.getElementById('container');
let rowCountSelector = document.getElementById('rowCountSelector');
let generateFileBtn = document.getElementById('generateFileBtn');
let applyChartBtn = document.getElementById('applyChartBtn');
let outputContent = document.getElementById('outputContent');
let fileNameInput = document.getElementById('fileNameInput'); 
let toggleEditorBtn = document.getElementById('toggleEditorBtn'); 
let editorWrapper = document.getElementById('editor-wrapper'); 

const COLUMN_COUNT = 4;
const MAX_ROWS_TO_SELECT = 64;

// 譜面ファイルの読み込み関数
function loadChart() {
    fetch('./default.b4u')
        .then(response => {
            if (!response.ok) {
                return Promise.reject(new Error(`HTTP Error: ${response.statusText}`));
            }
            return response.text();
        })
        .then(data => {
            const lines = data.split('\n').map(line => line.trim()).filter(line => line.length > 0);
            const chartData = lines.filter(line => !line.startsWith('#'));
            NOTE_PATTERNS = chartData;
            
            if (NOTE_PATTERNS.length === 0) {
                console.error("Chart file loaded but contains no note data.");
                return;
            }
            
            console.log("Chart loaded. Starting game.");
            chartLoaded = true; 
            requestAnimationFrame(gameLoop);
        })
        .catch(error => {
            console.error("Error loading chart file. Please use a local server (e.g., Live Server) in Chrome.", error);
            requestAnimationFrame(gameLoop); 
        });
}

// リセット関数
function resetGame() {
    if (isResetting) return; 
    isResetting = true;
    isPaused = false; 

    score = 0;
    pCount = 0; bCount = 0; gCount = 0; mCount = 0;
    fastCount = 0; lateCount = 0;
    totalJudgments = 0; totalAccuracy = 0;
    
    notes.length = 0; 
    currentNoteIndex = 0;

    if (scoreSpan) scoreSpan.textContent = 0;
    if (pCountSpan) pCountSpan.textContent = 0;
    if (bCountSpan) bCountSpan.textContent = 0;
    if (gCountSpan) gCountSpan.textContent = 0;
    if (mCountSpanOriginal) mCountSpanOriginal.textContent = 0;
    if (document.getElementById('accuracyAvg')) document.getElementById('accuracyAvg').textContent = "0.00%";
    if (document.getElementById('fastCount')) document.getElementById('fastCount').textContent = 0;
    if (document.getElementById('lateCount')) document.getElementById('lateCount').textContent = 0;

    setTimeout(() => {
        isResetting = false;
        lastNoteTime = 0; 
    }, 1000);
}

// ポーズ切り替え関数
function togglePause() {
    if (!chartLoaded || isResetting) return;

    isPaused = !isPaused;

    if (isPaused) {
        pauseStartTime = performance.now();
        if (audioContext.state === 'running') {
            audioContext.suspend();
        }
    } else {
        const currentTime = performance.now();
        const duration = currentTime - pauseStartTime;
        
        lastNoteTime += duration;
        
        if (audioContext.state === 'suspended') {
            audioContext.resume();
        }
    }
}

// エディタ関数
function generateList(numRows) {
    if (!container) return;
    container.innerHTML = ''; 
    let currentRowTotal = 0; 

    for (let r = 0; r < numRows; r++) {
        currentRowTotal++; 
        const row = document.createElement('div');
        row.classList.add('row');
        row.id = `row-${currentRowTotal}`;

        for (let c = 1; c <= COLUMN_COUNT; c++) {
            const itemDiv = document.createElement('div');
            itemDiv.classList.add('checkbox-item');
            const checkboxId = `row${currentRowTotal}-col${c}`;

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.id = checkboxId;
            checkbox.name = `row${currentRowTotal}`;

            itemDiv.appendChild(checkbox);
            row.appendChild(itemDiv);
        }
        container.appendChild(row);
    }
}

function generateFileContent() {
    if (!container) return "";
    let fileContent = "#key\t4\n\n";
    const rows = Array.from(container.querySelectorAll('.row'));
    
    for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        let binaryLine = '';
        const rowNumber = parseInt(row.id.replace('row-', ''), 10);
        
        for (let c = 1; c <= COLUMN_COUNT; c++) {
            const checkboxId = `row${rowNumber}-col${c}`; 
            const checkbox = document.getElementById(checkboxId);

            if (checkbox && checkbox.checked) {
                binaryLine += '1';
            } else {
                binaryLine += '0';
            }
        }
        fileContent += binaryLine + '\n';
    }
    
    return fileContent.trim();
}

function generateChartDataFromEditor() {
    if (!container) return [];
    const rows = Array.from(container.querySelectorAll('.row'));
    const chartData = [];

    for (let i = rows.length - 1; i >= 0; i--) {
        const row = rows[i];
        let binaryLine = '';
        const rowNumber = parseInt(row.id.replace('row-', ''), 10);
        
        for (let c = 1; c <= COLUMN_COUNT; c++) {
            const checkboxId = `row${rowNumber}-col${c}`; 
            const checkbox = document.getElementById(checkboxId);

            if (checkbox && checkbox.checked) {
                binaryLine += '1';
            } else {
                binaryLine += '0';
            }
        }
        chartData.push(binaryLine);
    }
    return chartData;
}

// UIイベントリスナー
if (speedInput) speedInput.addEventListener('input', (e) => {
    noteSpeed = Number(e.target.value);
    speedValueSpan.textContent = e.target.value;
});

if (bpmInput) bpmInput.addEventListener('input', (e) => {
    const bpm = Number(e.target.value);
    noteInterval = (60 / bpm) * 1000 / 4; 
    bpmValueSpan.textContent = bpm;
});

// ガイド音を生成する関数
function playGuideSound() {
    if (!isGuideSoundEnabled) return;

    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(440, audioContext.currentTime);
    gainNode.gain.setValueAtTime(0.5, audioContext.currentTime);

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    const duration = 0.05;
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + duration);
}

// ノーツの生成
function createNote() {
    if (NOTE_PATTERNS.length === 0) return;

    const pattern = NOTE_PATTERNS[currentNoteIndex];
    let noteGenerated = false;

    for (let i = 0; i < LANE_COUNT; i++) {
        if (pattern[i] === '1') {
            const laneX = LANE_CENTERS[i];

            notes.push({
                x: laneX - noteWidth / 2, 
                y: 0 - scaledNoteHeight,
                width: noteWidth,
                height: noteHeight,
                key: LANE_KEYS[i], 
                judgmentMade: false,
                hasPlayedGuideSound: false,
                isHit: false 
            });
            noteGenerated = true;
        }
    }

    currentNoteIndex = (currentNoteIndex + 1) % NOTE_PATTERNS.length;
}

// ゲームの描画
function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // ★ キービームの描画 (ポーズ中でも描画) ★
    for(let i = 0; i < LANE_COUNT; i++) {
        const key = LANE_KEYS[i];
        if (keysPressed[key]) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
            ctx.fillRect(LANE_WIDTH * i, 0, LANE_WIDTH, canvas.height);
        }
    }
    
    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    for(let i = 1; i < LANE_COUNT; i++) {
        ctx.beginPath();
        ctx.moveTo(canvas.width * (i/LANE_COUNT), 0);
        ctx.lineTo(canvas.width * (i/LANE_COUNT), canvas.height);
        ctx.stroke();
    }

    ctx.fillStyle = 'lime';
    ctx.fillRect(0, judgmentLineY, canvas.width, 5);
    
    ctx.fillStyle = 'cyan';
    notes.forEach(note => {
        // 叩いていないノーツだけを描画
        if (!note.isHit) {
            ctx.fillRect(note.x, note.y, note.width, note.height);
        }
    });

    // スコア表示
    if (scoreSpan) scoreSpan.textContent = score;
    if (pCountSpan) pCountSpan.textContent = pCount; 
    if (bCountSpan) bCountSpan.textContent = bCount;
    if (gCountSpan) gCountSpan.textContent = gCount;
    if (mCountSpanOriginal) mCountSpanOriginal.textContent = mCount;
    
    if (document.getElementById('accuracyAvg')) {
        const avgAccuracy = totalJudgments > 0 ? (totalAccuracy / totalJudgments) : 0.00;
        document.getElementById('accuracyAvg').textContent = avgAccuracy.toFixed(2) + '%';
        if (document.getElementById('fastCount')) document.getElementById('fastCount').textContent = fastCount;
        if (document.getElementById('lateCount')) document.getElementById('lateCount').textContent = lateCount;
    }

    if (!chartLoaded) {
        ctx.fillStyle = 'red';
        ctx.font = '24px Arial';
        ctx.fillText('Loading chart data...', 10, 30);
    }

    if (isPaused) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'white';
        ctx.font = '40px Arial';
        ctx.textAlign = 'center';
        ctx.fillText("PAUSED", canvas.width / 2, canvas.height / 2);
        ctx.textAlign = 'left'; 
    }
}

// ノーツの更新
function update() {
    for (let i = notes.length - 1; i >= 0; i--) {
        notes[i].y += noteSpeed;

        if (!notes[i].hasPlayedGuideSound && notes[i].y >= judgmentLineY) {
            playGuideSound();
            notes[i].hasPlayedGuideSound = true;
        }
        
        const missBoundary = judgmentLineY + (noteSpeed * missFrames);
        if (notes[i].y > missBoundary && !notes[i].judgmentMade) {
            mCount++;
            totalAccuracy += 0;
            totalJudgments++;
            notes[i].judgmentMade = true; 
        }

        if (notes[i].y > canvas.height) {
            notes.splice(i, 1);
        }
    }
}

// キー入力の処理
document.addEventListener('keydown', (e) => {
    // 入力フォーム操作中は無視
    if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;

    const key = e.key.toLowerCase();

    // Rキーでリセット (いつでも有効)
    if (key === 'r') {
        resetGame();
        return;
    }

    // スペースキーでポーズ (いつでも有効)
    if (e.code === 'Space') {
        e.preventDefault();
        togglePause();
        return;
    }

    // ★ 修正: キービーム用のフラグは、ポーズ中でも更新する ★
    if (LANE_KEYS.includes(key)) {
        keysPressed[key] = true;
    }

    // リセット中またはポーズ中は、ここから下の「ゲーム判定処理」を行わない
    if (isResetting || isPaused) return;

    // ゲーム判定処理
    if (LANE_KEYS.includes(key)) {
        let bestNoteIndex = -1;
        
        const targetNotes = notes.filter(note => !note.judgmentMade && note.key === key);

        if (targetNotes.length > 0) {
            targetNotes.sort((a, b) => {
                const distA = Math.abs(a.y + scaledNoteHeight - judgmentLineY);
                const distB = Math.abs(b.y + scaledNoteHeight - judgmentLineY);
                return distA - distB;
            });
            
            const closestNote = targetNotes[0];
            bestNoteIndex = notes.indexOf(closestNote);

            const distance = closestNote.y + scaledNoteHeight - judgmentLineY; 
            const absDistance = Math.abs(distance);
            const distanceInFrames = absDistance / noteSpeed;
            
            if (distanceInFrames <= missFrames + epsilon) {
                if (distance < 0) {
                    fastCount++;
                } else if (distance > 0) {
                    lateCount++;
                }

                const maxDeviation = missFrames;
                const accuracy = Math.max(0, 100 - (distanceInFrames / maxDeviation) * 100);
                
                totalAccuracy += accuracy;
                totalJudgments++;

                if (distanceInFrames <= 2 + epsilon) {
                    score += 100;
                    pCount++; 
                } else if (distanceInFrames <= 4 + epsilon) {
                    score += 50;
                    bCount++;
                } else if (distanceInFrames <= 6 + epsilon) {
                    score += 10;
                    gCount++;
                }
                
                closestNote.judgmentMade = true;
                closestNote.isHit = true; 
            }
        }
    }
});

document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (validKeys.includes(key)) {
        keysPressed[key] = false;
    }
});

// ★ フォーカスが外れたら全キーをリセット (押しっぱなし防止)
window.addEventListener('blur', () => {
    for (let key in keysPressed) {
        keysPressed[key] = false;
    }
});

// ゲームループ
function gameLoop(timestamp) {
    if (!chartLoaded) {
        draw();
        requestAnimationFrame(gameLoop);
        return;
    }

    if (isResetting || isPaused) {
        draw();
        requestAnimationFrame(gameLoop);
        return;
    }

    if (lastNoteTime === 0) {
        lastNoteTime = timestamp - noteInterval; 
    }
    
    if (timestamp - lastNoteTime > noteInterval) {
        createNote();
        lastNoteTime = timestamp;
    }

    update();
    draw();

    requestAnimationFrame(gameLoop);
}

document.body.addEventListener('click', () => {
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }
});

// DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
    speedInput = document.getElementById('speedInput');
    speedValueSpan = document.getElementById('speedValue');
    bpmInput = document.getElementById('bpmInput');
    bpmValueSpan = document.getElementById('bpmValue');
    guideSoundCheckbox = document.getElementById('guideSoundCheckbox'); 
    scoreSpan = document.getElementById('score');
    pCountSpan = document.getElementById('jcCount');
    bCountSpan = document.getElementById('jCount');
    gCountSpan = document.getElementById('aCount');
    mCountSpanOriginal = document.getElementById('mCount');
    resetBtn = document.getElementById('resetBtn');

    container = document.getElementById('container');
    rowCountSelector = document.getElementById('rowCountSelector');
    generateFileBtn = document.getElementById('generateFileBtn');
    applyChartBtn = document.getElementById('applyChartBtn');
    outputContent = document.getElementById('outputContent');
    fileNameInput = document.getElementById('fileNameInput'); 
    toggleEditorBtn = document.getElementById('toggleEditorBtn'); 
    editorWrapper = document.getElementById('editor-wrapper');
    
    // --- キーコンフィグの初期化 ---
    const keyInputs = document.querySelectorAll('.key-input');
    keyInputs.forEach(input => {
        input.addEventListener('keydown', (e) => {
            e.preventDefault(); 
            
            const laneIndex = parseInt(input.getAttribute('data-lane'));
            const newKey = e.key.toLowerCase();
            
            // キー配列を更新
            LANE_KEYS[laneIndex] = newKey;
            
            // 表示を更新
            input.value = e.key.toUpperCase();
            
            input.blur();
        });
        
        input.addEventListener('focus', () => {
            input.select();
        });
    });

    if (rowCountSelector) {
        for (let i = 1; i <= MAX_ROWS_TO_SELECT; i++) {
            const option = document.createElement('option');
            option.value = i;
            option.textContent = `${i} 行`;
            rowCountSelector.appendChild(option);
        }
        rowCountSelector.value = 4; 

        generateList(parseInt(rowCountSelector.value, 10));
        
        rowCountSelector.addEventListener('change', (event) => {
            const numRows = parseInt(event.target.value, 10);
            if (numRows >= 1 && numRows <= MAX_ROWS_TO_SELECT) {
                generateList(numRows);
            }
        });
    }

    if (toggleEditorBtn && editorWrapper) {
        toggleEditorBtn.addEventListener('click', () => {
            const isHidden = editorWrapper.classList.toggle('hidden');
            if (isHidden) {
                toggleEditorBtn.textContent = '📝 譜面エディタを表示';
            } else {
                toggleEditorBtn.textContent = '📝 譜面エディタを隠す';
            }
        });
    }

    if (generateFileBtn) {
        generateFileBtn.addEventListener('click', () => {
            const content = generateFileContent();
            outputContent.textContent = content;

            let fileName = fileNameInput.value.trim() || 'default';
            fileName += '.b4u';

            const blob = new Blob([content], { type: 'text/plain' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = fileName;
            
            document.body.appendChild(a);
            a.click();
            
            document.body.removeChild(a);
            URL.revokeObjectURL(a.href);
        });
    }

    if (applyChartBtn) {
        applyChartBtn.addEventListener('click', () => {
            const newChartData = generateChartDataFromEditor();
            if (newChartData.length > 0) {
                NOTE_PATTERNS = newChartData; 
                resetGame(); 
                outputContent.textContent = "譜面を適用し、リセットしました！";
            }
        });
    }

    if (guideSoundCheckbox) {
        guideSoundCheckbox.addEventListener('change', (e) => {
            isGuideSoundEnabled = e.target.checked;
        });
    }

    if (resetBtn) {
        resetBtn.addEventListener('click', resetGame);
    }

    const dropZone = document.body;
    dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
    });

    dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        const files = e.dataTransfer.files;
        if (files.length === 0) return;

        const file = files[0];
        const reader = new FileReader();
        
        reader.onload = (event) => {
            const content = event.target.result;
            const lines = content.split('\n').map(line => line.trim()).filter(line => line.length > 0);
            const newChartData = lines.filter(line => !line.startsWith('#'));

            if (newChartData.length > 0) {
                NOTE_PATTERNS = newChartData;
                resetGame(); 
                if (outputContent) {
                    outputContent.textContent = `ドロップされた "${file.name}" を適用しました！`;
                }
            }
        };
        reader.readAsText(file);
    });
    
    loadChart();
});