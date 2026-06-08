const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// HUD Elements
const hudScore = document.getElementById('hud-score');
const hudHiScore = document.getElementById('hud-hiscore');

// Screen Overlays
const startScreen = document.getElementById('start-screen');
const gameOverScreen = document.getElementById('game-over-screen');
const initialsScreen = document.getElementById('initials-screen');

// Scoreboard Displays
const startHighScoreDisplay = document.getElementById('start-high-score');
const gameOverHighScoreDisplay = document.getElementById('game-over-high-score');
const leaderboardList = document.getElementById('leaderboard-list');
const newHighScoreDisplay = document.getElementById('new-high-score-display');
const finalScoreDisplay = document.getElementById('final-score');
const initialsInput = document.getElementById('initials-input');
const uploadStatus = document.getElementById('upload-status');
const gameContainer = document.getElementById('game-container');

// API Configuration
const API_URL = "https://script.google.com/macros/s/AKfycbxEcmKfj9-Tg5K9QlM1-LXAwycNaplQNBtrELz_qQt5LDkL27BmfntC-RnmNatfJPKs/exec";
let globalLeaderboard = [];

// Local High Score
let highScore = localStorage.getItem('snakeHighScore') || 0;
updateHudHighScore(highScore);

// Audio Setup
let audioCtx = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

// 8-bit Sound Synthesizers
function playTone(freq, duration, type = 'square', volume = 0.05) {
    if (!audioCtx) return;
    try {
        const osc = audioCtx.createOscillator();
        const gainNode = audioCtx.createGain();
        
        osc.type = type;
        osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
        
        gainNode.gain.setValueAtTime(volume, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
        
        osc.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        
        osc.start();
        osc.stop(audioCtx.currentTime + duration);
    } catch (e) {
        console.warn("Audio synthesis error:", e);
    }
}

function playStartSound() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const notes = [261.63, 329.63, 392.00, 523.25]; // C4, E4, G4, C5
    notes.forEach((freq, index) => {
        setTimeout(() => {
            playTone(freq, 0.15, 'square', 0.06);
        }, index * 120);
    });
}

function playEatSound(special = false) {
    if (!audioCtx) return;
    if (special) {
        // Double pitch slide for special items
        playTone(523.25, 0.1, 'triangle', 0.08); // C5
        setTimeout(() => {
            playTone(783.99, 0.15, 'pulse' in audioCtx ? 'pulse' : 'square', 0.08); // G5
        }, 80);
    } else {
        // Classic retro coin chirp
        playTone(659.25, 0.08, 'square', 0.06); // E5
        setTimeout(() => {
            playTone(987.77, 0.12, 'square', 0.06); // B5
        }, 60);
    }
}

function playTurnSound() {
    if (!audioCtx) return;
    // Micro click
    playTone(1200, 0.02, 'triangle', 0.02);
}

function playCrashSound() {
    if (!audioCtx) return;
    try {
        // Noise explosion
        const bufferSize = audioCtx.sampleRate * 0.25;
        const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        
        const noise = audioCtx.createBufferSource();
        noise.buffer = buffer;
        
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(600, audioCtx.currentTime);
        filter.frequency.exponentialRampToValueAtTime(30, audioCtx.currentTime + 0.25);
        
        const gainNode = audioCtx.createGain();
        gainNode.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.25);
        
        noise.connect(filter);
        filter.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        noise.start();
        
        // Sad arpeggio follow up
        setTimeout(() => {
            const sadNotes = [392.00, 311.13, 261.63, 196.00]; // G4, Eb4, C4, G3
            sadNotes.forEach((freq, index) => {
                setTimeout(() => {
                    playTone(freq, 0.25, 'sawtooth', 0.05);
                }, index * 180);
            });
        }, 150);
    } catch (e) {
        console.warn("Crash audio error:", e);
    }
}

// Fetch Leaderboard from Spreadsheet API
async function fetchLeaderboard() {
    try {
        const response = await fetch(API_URL + "?game=Snake");
        const data = await response.json();
        globalLeaderboard = data;
        
        leaderboardList.innerHTML = '';
        if (data.length === 0) {
            leaderboardList.innerHTML = '<li>NO SCORES YET</li>';
        } else {
            data.forEach(entry => {
                const li = document.createElement('li');
                li.innerHTML = `<span>${entry.initials}</span> <span class="leaderboard-score">${entry.score}</span>`;
                leaderboardList.appendChild(li);
            });
        }
    } catch (e) {
        leaderboardList.innerHTML = '<li>ERROR LOADING DATA</li>';
    }
}
fetchLeaderboard();

// Game Configuration & Variables
const GRID_SIZE = 20;
const TILE_COUNT = 20; // 20x20 cells of 20px = 400x400px
const COLOR_BG = '#030a03';
const COLOR_GREEN = '#33ff00';
const COLOR_DIM = '#146600';
const COLOR_WHITE = '#ffffff';

let snake = [];
let direction = 'RIGHT';
let nextDirection = 'RIGHT';
let food = { x: 0, y: 0, type: 'pill' }; // type: 'pill' or 'kit'
let score = 0;
let gameState = 'START'; // START, PLAYING, INITIALS_INPUT, GAME_OVER
let frame = 0;
let gameInterval = null;
let baseSpeed = 130; // ms per tick
let currentSpeed = 130;

// Floating Score Popups
let popups = [];

// 8-bit Custom Matrix Sprites (8x8)
const doctorSprite = [
    [0,0,1,1,1,1,0,0],
    [0,1,1,1,1,1,1,0],
    [1,1,2,1,1,2,1,1], // eyes (white)
    [1,1,1,1,1,1,1,1],
    [0,1,2,2,2,2,1,0], // surgical mask
    [0,1,2,2,2,2,1,0],
    [0,0,2,2,2,2,0,0],
    [0,0,0,1,1,0,0,0]
];

const patientSprite = [
    [0,0,0,1,1,0,0,0],
    [0,0,1,1,1,1,0,0],
    [0,0,1,0,0,1,0,0], // patients eyes
    [0,0,1,1,1,1,0,0],
    [0,1,1,1,1,1,1,0], // green hospital gown
    [0,1,1,1,1,1,1,0],
    [0,1,1,1,1,1,1,0],
    [0,0,1,1,1,1,0,0]
];

const pillSprite = [
    [0,0,0,2,2,0,0,0],
    [0,0,2,2,2,2,0,0],
    [0,2,2,2,2,2,2,0], // top half (white pill)
    [0,2,2,2,2,2,2,0],
    [0,1,1,1,1,1,1,0], // bottom half (green pill)
    [0,1,1,1,1,1,1,0],
    [0,0,1,1,1,1,0,0],
    [0,0,0,1,1,0,0,0]
];

const kitSprite = [
    [0,0,0,0,0,0,0,0],
    [0,1,1,1,1,1,1,0],
    [1,1,1,2,2,1,1,1], // first aid box with white cross
    [1,1,2,2,2,2,1,1],
    [1,1,2,2,2,2,1,1],
    [1,1,1,2,2,1,1,1],
    [0,1,1,1,1,1,1,0],
    [0,0,0,0,0,0,0,0]
];

// Helper: Format scores to 4 digits
function formatScore(num) {
    return String(num).padStart(4, '0');
}

function updateHudHighScore(scoreValue) {
    if (hudHiScore) hudHiScore.textContent = formatScore(scoreValue);
    if (startHighScoreDisplay) startHighScoreDisplay.textContent = scoreValue;
    if (gameOverHighScoreDisplay) gameOverHighScoreDisplay.textContent = scoreValue;
}

// Draw Sprite Helper
function drawSprite(matrix, gridX, gridY) {
    const startX = gridX * GRID_SIZE;
    const startY = gridY * GRID_SIZE;
    const pixelSize = GRID_SIZE / 8; // 8x8 pixels per grid cell
    
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            const val = matrix[r][c];
            if (val === 1) {
                ctx.fillStyle = COLOR_GREEN;
                ctx.fillRect(startX + c * pixelSize, startY + r * pixelSize, pixelSize - 0.5, pixelSize - 0.5);
            } else if (val === 2) {
                ctx.fillStyle = COLOR_WHITE;
                ctx.fillRect(startX + c * pixelSize, startY + r * pixelSize, pixelSize - 0.5, pixelSize - 0.5);
            }
        }
    }
}

// Background Binary Data Visuals
function drawBackground() {
    ctx.fillStyle = COLOR_BG;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // Draw grid lines (subtle dark green)
    ctx.strokeStyle = 'rgba(51, 255, 0, 0.03)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= TILE_COUNT; i++) {
        // Vertical lines
        ctx.beginPath();
        ctx.moveTo(i * GRID_SIZE, 0);
        ctx.lineTo(i * GRID_SIZE, canvas.height);
        ctx.stroke();
        
        // Horizontal lines
        ctx.beginPath();
        ctx.moveTo(0, i * GRID_SIZE);
        ctx.lineTo(canvas.width, i * GRID_SIZE);
        ctx.stroke();
    }
    
    // Binary noise flowing in background
    ctx.fillStyle = 'rgba(51, 255, 0, 0.08)';
    ctx.font = "14px 'VT323', monospace";
    for (let i = 0; i < 20; i++) {
        let x = ((i * 73 + frame * 0.1) % canvas.width);
        let y = (i * 41) % canvas.height;
        ctx.fillText(i % 2 === 0 ? "1" : "0", x, y);
    }
}

function spawnFood() {
    let valid = false;
    let newX, newY;
    
    while (!valid) {
        newX = Math.floor(Math.random() * TILE_COUNT);
        newY = Math.floor(Math.random() * TILE_COUNT);
        
        // Check if food coordinates collide with snake body
        valid = true;
        for (let segment of snake) {
            if (segment.x === newX && segment.y === newY) {
                valid = false;
                break;
            }
        }
    }
    
    // 15% chance to spawn medical kit instead of pill
    const type = Math.random() < 0.15 ? 'kit' : 'pill';
    food = { x: newX, y: newY, type };
}

// Add Floating Popup Text
function spawnPopup(text, gridX, gridY, color = '#ffcc00') {
    popups.push({
        text,
        x: gridX * GRID_SIZE + GRID_SIZE / 2,
        y: gridY * GRID_SIZE,
        age: 0,
        maxAge: 30,
        color
    });
}

function updateAndDrawPopups() {
    ctx.font = "20px 'VT323', monospace";
    ctx.textAlign = 'center';
    
    for (let i = popups.length - 1; i >= 0; i--) {
        const p = popups[i];
        p.y -= 0.6; // float upwards
        p.age++;
        
        ctx.fillStyle = p.color;
        // Fade out
        const alpha = 1 - (p.age / p.maxAge);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillText(p.text, p.x, p.y);
        ctx.restore();
        
        if (p.age >= p.maxAge) {
            popups.splice(i, 1);
        }
    }
}

function startGame() {
    snake = [
        { x: 10, y: 10 },
        { x: 9, y: 10 },
        { x: 8, y: 10 }
    ];
    direction = 'RIGHT';
    nextDirection = 'RIGHT';
    score = 0;
    popups = [];
    currentSpeed = baseSpeed;
    
    hudScore.textContent = formatScore(score);
    
    startScreen.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    initialsScreen.classList.add('hidden');
    
    spawnFood();
    gameState = 'PLAYING';
    
    playStartSound();
    
    // Clear old loop and start new
    if (gameInterval) clearInterval(gameInterval);
    runGameLoop();
}

function runGameLoop() {
    if (gameInterval) clearInterval(gameInterval);
    gameInterval = setInterval(() => {
        if (gameState === 'PLAYING') {
            updateGame();
            drawGame();
            frame++;
        }
    }, currentSpeed);
}

function updateGame() {
    direction = nextDirection;
    
    // Calculate new head position
    const head = { ...snake[0] };
    if (direction === 'UP') head.y--;
    else if (direction === 'DOWN') head.y++;
    else if (direction === 'LEFT') head.x--;
    else if (direction === 'RIGHT') head.x++;
    
    // Check wall collision
    if (head.x < 0 || head.x >= TILE_COUNT || head.y < 0 || head.y >= TILE_COUNT) {
        triggerGameOver();
        return;
    }
    
    // Check self collision (skip the tail end because it moves out of the way)
    for (let i = 0; i < snake.length - 1; i++) {
        if (snake[i].x === head.x && snake[i].y === head.y) {
            triggerGameOver();
            return;
        }
    }
    
    // Insert new head
    snake.unshift(head);
    
    // Check food collision
    if (head.x === food.x && head.y === food.y) {
        const isKit = food.type === 'kit';
        const points = isKit ? 20 : 10;
        
        score += points;
        hudScore.textContent = formatScore(score);
        
        playEatSound(isKit);
        spawnPopup(`+${points}`, food.x, food.y, isKit ? '#33ff00' : '#ffcc00');
        
        spawnFood();
        
        // Slightly speed up game
        if (currentSpeed > 60) {
            currentSpeed -= 3;
            runGameLoop();
        }
    } else {
        // Remove tail segment if we didn't eat food
        snake.pop();
    }
}

function drawGame() {
    drawBackground();
    
    // Draw Food
    if (food.type === 'kit') {
        drawSprite(kitSprite, food.x, food.y);
    } else {
        drawSprite(pillSprite, food.x, food.y);
    }
    
    // Draw Snake Head
    drawSprite(doctorSprite, snake[0].x, snake[0].y);
    
    // Draw Snake Body segments (patients)
    for (let i = 1; i < snake.length; i++) {
        drawSprite(patientSprite, snake[i].x, snake[i].y);
    }
    
    // Draw Floating Text Popups
    updateAndDrawPopups();
}

function triggerGameOver() {
    gameState = 'GAME_OVER';
    clearInterval(gameInterval);
    
    playCrashSound();
    
    // Trigger CRT Screenshake effect
    gameContainer.classList.add('shake');
    setTimeout(() => {
        gameContainer.classList.remove('shake');
    }, 250);
    
    finalScoreDisplay.textContent = score;
    
    // Save locally
    if (score > highScore) {
        highScore = score;
        localStorage.setItem('snakeHighScore', highScore);
        updateHudHighScore(highScore);
    }
    
    // Check if eligible for Leaderboard (top 3 scores)
    let isGlobalHighScore = false;
    if (score > 0) {
        if (globalLeaderboard.length < 3) {
            isGlobalHighScore = true;
        } else {
            const lowestScore = globalLeaderboard[globalLeaderboard.length - 1].score;
            if (score > lowestScore) {
                isGlobalHighScore = true;
            }
        }
    }
    
    if (isGlobalHighScore) {
        gameState = 'INITIALS_INPUT';
        newHighScoreDisplay.textContent = score;
        initialsInput.value = '';
        uploadStatus.textContent = '';
        initialsInput.disabled = false;
        initialsScreen.classList.remove('hidden');
        setTimeout(() => initialsInput.focus(), 150);
    } else {
        gameState = 'GAME_OVER';
        gameOverScreen.classList.remove('hidden');
    }
    
    // Draw last static frame with red tinted crash grid
    drawGame();
    ctx.fillStyle = 'rgba(255, 51, 0, 0.15)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
}

// Input Controllers (WASD & Arrows)
function handleDirectionInput(newDir) {
    if (gameState === 'PLAYING') {
        if (newDir === 'UP' && direction !== 'DOWN') { nextDirection = 'UP'; playTurnSound(); }
        else if (newDir === 'DOWN' && direction !== 'UP') { nextDirection = 'DOWN'; playTurnSound(); }
        else if (newDir === 'LEFT' && direction !== 'RIGHT') { nextDirection = 'LEFT'; playTurnSound(); }
        else if (newDir === 'RIGHT' && direction !== 'LEFT') { nextDirection = 'RIGHT'; playTurnSound(); }
    }
}

window.addEventListener('keydown', (e) => {
    initAudio();
    
    // Prevent default scrolling keys
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key) || ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.code)) {
        if (gameState !== 'INITIALS_INPUT') {
            e.preventDefault();
        }
    }
    
    if (gameState === 'PLAYING') {
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') handleDirectionInput('UP');
        else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') handleDirectionInput('DOWN');
        else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') handleDirectionInput('LEFT');
        else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') handleDirectionInput('RIGHT');
    } else if (gameState === 'START' || gameState === 'GAME_OVER') {
        if (e.key === ' ' || e.code === 'Space' || e.key === 'Enter') {
            startGame();
        }
    }
});

// Touch and Swipe Controls
let touchStartX = 0;
let touchStartY = 0;

window.addEventListener('touchstart', (e) => {
    initAudio();
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    
    // Prevent default touch scrolls only if playing
    if (gameState === 'PLAYING') {
        e.preventDefault();
    }
}, { passive: false });

window.addEventListener('touchmove', (e) => {
    if (gameState === 'PLAYING') {
        e.preventDefault();
    }
}, { passive: false });

window.addEventListener('touchend', (e) => {
    if (gameState !== 'PLAYING') {
        // Tap on screen restarts/starts
        if (gameState === 'START' || gameState === 'GAME_OVER') {
            if (e.target !== initialsInput) {
                startGame();
            }
        }
        return;
    }
    
    const diffX = e.changedTouches[0].clientX - touchStartX;
    const diffY = e.changedTouches[0].clientY - touchStartY;
    
    // Threshold to prevent minor adjustments
    if (Math.abs(diffX) > 30 || Math.abs(diffY) > 30) {
        if (Math.abs(diffX) > Math.abs(diffY)) {
            // Horizontal swipe
            if (diffX > 0) handleDirectionInput('RIGHT');
            else handleDirectionInput('LEFT');
        } else {
            // Vertical swipe
            if (diffY > 0) handleDirectionInput('DOWN');
            else handleDirectionInput('UP');
        }
    }
});

// Click listener to start
window.addEventListener('mousedown', (e) => {
    initAudio();
    if ((gameState === 'START' || gameState === 'GAME_OVER') && e.target !== initialsInput) {
        startGame();
    }
});

// Initials Input Listener
initialsInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && initialsInput.value.trim().length > 0) {
        uploadStatus.textContent = 'TRANSMITTING DATA...';
        initialsInput.disabled = true;
        
        const payload = {
            game: "Snake",
            initials: initialsInput.value.toUpperCase().substring(0, 15),
            score: score
        };
        
        fetch(API_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain' },
            body: JSON.stringify(payload)
        }).then(() => {
            // Success assumes because no-cors is opaque
            fetchLeaderboard().then(() => {
                initialsScreen.classList.add('hidden');
                gameOverScreen.classList.remove('hidden');
                gameState = 'GAME_OVER';
            });
        }).catch(err => {
            uploadStatus.textContent = 'TRANSMISSION ERROR';
            initialsInput.disabled = false;
        });
    }
});

// Static Loop for Menu Animation (Binary background data moves)
function menuLoop() {
    if (gameState === 'START' || gameState === 'GAME_OVER') {
        drawBackground();
        updateAndDrawPopups();
        frame++;
        requestAnimationFrame(menuLoop);
    }
}

// Initial draw/boot
drawBackground();
requestAnimationFrame(menuLoop);

// Expose variables to window for automated testing (getters/setters bind to local closure)
Object.defineProperty(window, 'gameState', {
    get: () => gameState,
    set: (val) => { gameState = val; }
});
Object.defineProperty(window, 'nextDirection', {
    get: () => nextDirection,
    set: (val) => { nextDirection = val; }
});
Object.defineProperty(window, 'direction', {
    get: () => direction,
    set: (val) => { direction = val; }
});
Object.defineProperty(window, 'snake', {
    get: () => snake,
    set: (val) => { snake = val; }
});
Object.defineProperty(window, 'updateGame', {
    get: () => updateGame
});
Object.defineProperty(window, 'score', {
    get: () => score,
    set: (val) => { score = val; }
});
Object.defineProperty(window, 'food', {
    get: () => food,
    set: (val) => { food = val; }
});
Object.defineProperty(window, 'spawnFood', {
    get: () => spawnFood
});
Object.defineProperty(window, 'currentSpeed', {
    get: () => currentSpeed,
    set: (val) => { currentSpeed = val; }
});
Object.defineProperty(window, 'startGame', {
    get: () => startGame
});

