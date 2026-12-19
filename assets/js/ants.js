// ===== Ant Colony Optimization Simulation =====
// Enveloppé dans une IIFE : `projects.html` charge aussi dijkstra.js, et les
// deux scripts classiques partagent la portée globale.
(function () {

// Canvas setup
let antsCanvas, antsCtx;

// Simulation parameters
const NUM_ANTS = 25;
const PHEROMONE_EVAPORATION = 0.95;
const PHEROMONE_DEPOSIT = 0.15;
let ANT_SPEED = 2; // modifiable via le slider de vitesse
const GRID_SIZE = 15;

// Paramètres ACO : les phéromones sont LUES, pas seulement écrites.
const SENSOR_DISTANCE = 2 * GRID_SIZE; // capteurs à ~2 cellules devant
const SENSOR_SPREAD = 25 * Math.PI / 180; // capteurs à -25°, 0°, +25°
const PHEROMONE_FOLLOW_THRESHOLD = 0.05; // en dessous : pas de piste exploitable
const EPSILON = 0.15; // probabilité d'exploration aléatoire
const ANT_RADIUS = 5;

let deliveries = 0; // compteur de nourriture ramenée au nid

// World dimensions
let worldWidth = 800;
let worldHeight = 500;

// Positions en FRACTIONS du monde : le canvas fait ~604px en desktop, pas 800.
// Des coordonnées absolues mettaient la nourriture hors canvas (B1).
const NEST_FRACTION = { x: 0.12, y: 0.5 };
const FOOD_FRACTION = { x: 0.88, y: 0.5 };

// Nest and food positions
let nest = { x: 96, y: 250 };
let food = { x: 704, y: 250 };

// Pheromone grid
let pheromones = [];

// Ants array
let ants = [];

// Obstacles
let obstacles = [];

// Animation state
let isRunning = true;
let lastTime = 0;
let rafId = null; // frame rAF en attente : annulée avant tout reset/pause

// Élément en cours de drag (nest / food / obstacle)
let dragging = null;

// Respect de prefers-reduced-motion : une frame statique au lieu d'une boucle.
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ===== World Layout =====
// Recalcule nest, food et obstacles à partir des dimensions du monde :
// appelé à l'init ET au resize, sinon les positions absolues ne suivent pas.
function layoutWorld() {
    nest = {
        x: NEST_FRACTION.x * worldWidth,
        y: NEST_FRACTION.y * worldHeight
    };
    food = {
        x: FOOD_FRACTION.x * worldWidth,
        y: FOOD_FRACTION.y * worldHeight
    };
    initObstacles();
}

// ===== Initialize Obstacles =====
// Obstacles en fractions du monde. Le premier, centré sur l'axe nid→food,
// BLOQUE vraiment la route directe : les fourmis doivent contourner.
// Le second, en haut, rétrécit le passage du haut pour rendre le
// contournement visible (le corridor du bas reste le plus court).
function initObstacles() {
    const centralRadius = Math.max(30, 0.07 * worldWidth);
    obstacles = [
        {
            x: 0.5 * worldWidth,
            y: 0.5 * worldHeight,
            radius: centralRadius
        },
        {
            x: 0.5 * worldWidth,
            y: 0.18 * worldHeight,
            radius: Math.max(18, 0.045 * worldWidth)
        }
    ];
}

// ===== Pheromone helpers =====
function pheromoneValueAt(grid, x, y) {
    if (!grid || grid.length === 0 || !grid[0]) return 0;
    const col = Math.floor(x / GRID_SIZE);
    const row = Math.floor(y / GRID_SIZE);
    if (col < 0 || col >= grid.length || row < 0 || row >= grid[0].length) return 0;
    return grid[col][row];
}

function depositPheromone(x, y, amount) {
    const col = Math.floor(x / GRID_SIZE);
    const row = Math.floor(y / GRID_SIZE);
    if (col < 0 || col >= pheromones.length || row < 0 || row >= pheromones[0].length) return;
    pheromones[col][row] += amount;
}

function pointBlockedByObstacle(x, y, obs) {
    for (const o of obs) {
        if (Math.hypot(x - o.x, y - o.y) <= o.radius + ANT_RADIUS) return true;
    }
    return false;
}

// ===== Sensor-based direction (le cœur de l'ACO) =====
// Trois capteurs de phéromones devant la fourmi (-25°, 0°, +25°) à
// ~2*GRID_SIZE. La direction suit le capteur le plus chargé ; un capteur
// qui pointe dans un obstacle est ignoré. Sans piste exploitable, la
// fourmi vise sa cible (nid ou nourriture).
// Fonction pure, exposée sur window.antsSenseDirection.
function senseDirection(ant, grid, obs) {
    const obstaclesList = obs || [];
    let bestAngle = null;
    let bestValue = 0;
    for (let k = -1; k <= 1; k++) {
        const angle = ant.direction + k * SENSOR_SPREAD;
        const sx = ant.x + Math.cos(angle) * SENSOR_DISTANCE;
        const sy = ant.y + Math.sin(angle) * SENSOR_DISTANCE;
        if (pointBlockedByObstacle(sx, sy, obstaclesList)) continue;
        const value = pheromoneValueAt(grid, sx, sy);
        if (value > bestValue) {
            bestValue = value;
            bestAngle = angle;
        }
    }
    if (bestAngle !== null && bestValue >= PHEROMONE_FOLLOW_THRESHOLD) {
        return { angle: bestAngle, followed: true };
    }
    return {
        angle: Math.atan2(ant.target.y - ant.y, ant.target.x - ant.x),
        followed: false
    };
}

// ===== Ant Class =====
class Ant {
    constructor() {
        this.reset();
    }

    reset() {
        this.x = nest.x + (Math.random() - 0.5) * 20;
        this.y = nest.y + (Math.random() - 0.5) * 20;
        this.target = food;
        this.path = [];
        this.carriesFood = false;
        this.direction = Math.atan2(this.target.y - this.y, this.target.x - this.x);
    }

    update() {
        // 1. Direction : capteurs de phéromones + exploration ε
        const sensed = senseDirection(this, pheromones, obstacles);
        if (Math.random() < EPSILON) {
            // exploration aléatoire : l'angle de base + un virage large
            this.direction = sensed.angle + (Math.random() - 0.5) * 0.8;
        } else {
            // suit le capteur le plus chargé (ou la cible), avec un peu de bruit
            this.direction = sensed.angle + (Math.random() - 0.5) * 0.15;
        }

        // 2. Avance
        this.x += Math.cos(this.direction) * ANT_SPEED;
        this.y += Math.sin(this.direction) * ANT_SPEED;

        // Historique court (plus utilisé au rendu, gardé pour le debug/step)
        this.path.push({ x: this.x, y: this.y });
        if (this.path.length > 12) {
            this.path.shift();
        }

        // 3. Dépôt de phéromone : renforcé au retour vers le nid (trajet
        // nourriture), c'est lui qui trace la piste vers la nourriture.
        depositPheromone(
            this.x, this.y,
            this.carriesFood ? PHEROMONE_DEPOSIT * 3 : PHEROMONE_DEPOSIT
        );

        // 4. Cible atteinte ?
        const dx = this.target.x - this.x;
        const dy = this.target.y - this.y;
        if (Math.sqrt(dx * dx + dy * dy) < 12) {
            if (this.target === food) {
                this.carriesFood = true;
                this.target = nest;
            } else {
                this.carriesFood = false;
                this.target = food;
                deliveries++; // une livraison de plus au nid
                updateDeliveriesDom();
            }
            this.path = [];
            this.direction = Math.atan2(this.target.y - this.y, this.target.x - this.x);
        }

        // 5. Évite les obstacles : poussée hors du cercle
        for (const obs of obstacles) {
            const obsDx = this.x - obs.x;
            const obsDy = this.y - obs.y;
            const obsDistance = Math.sqrt(obsDx * obsDx + obsDy * obsDy);

            if (obsDistance < obs.radius + ANT_RADIUS) {
                // Push ant away from obstacle
                this.x += (obsDx / (obsDistance || 1)) * 3;
                this.y += (obsDy / (obsDistance || 1)) * 3;
            }
        }

        // 6. Reste dans le monde
        this.x = Math.max(0, Math.min(worldWidth, this.x));
        this.y = Math.max(0, Math.min(worldHeight, this.y));
    }

    draw() {
        // Disque seul : plus de trail individuel (les phéromones
        // rendues en fillRect racontent déjà les trajectories).
        antsCtx.fillStyle = this.carriesFood ? '#EF4444' : '#2563EB';
        antsCtx.beginPath();
        antsCtx.arc(this.x, this.y, ANT_RADIUS, 0, Math.PI * 2);
        antsCtx.fill();

        // Liseré sombre : lisible sur les zones de phéromone
        antsCtx.strokeStyle = '#0a0a0a';
        antsCtx.lineWidth = 1;
        antsCtx.stroke();
    }
}

// ===== Initialize Pheromones =====
function initPheromones() {
    const cols = Math.ceil(worldWidth / GRID_SIZE);
    const rows = Math.ceil(worldHeight / GRID_SIZE);

    pheromones = [];
    for (let i = 0; i < cols; i++) {
        pheromones[i] = [];
        for (let j = 0; j < rows; j++) {
            pheromones[i][j] = 0;
        }
    }
}

// ===== Initialize Ants =====
function initAnts() {
    ants = [];
    for (let i = 0; i < NUM_ANTS; i++) {
        ants.push(new Ant());
    }
}

// ===== Evaporate Pheromones =====
function evaporatePheromones() {
    for (let i = 0; i < pheromones.length; i++) {
        const column = pheromones[i];
        for (let j = 0; j < column.length; j++) {
            column[j] *= PHEROMONE_EVAPORATION;
            if (column[j] < 0.01) {
                column[j] = 0;
            }
        }
    }
}

// ===== Draw Pheromones =====
// Une cellule = un fillRect. alpha = min(value * 1.5, 0.85) : l'ancien rendu
// en arc plafonnait vers ~0.15 d'alpha effectif, quasi invisible (M3).
// Renvoie la valeur max de la grille (barre de stats).
function drawPheromones() {
    let maxValue = 0;
    const cols = pheromones.length;
    const rows = pheromones[0] ? pheromones[0].length : 0;

    for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
            const value = pheromones[i][j];
            if (value > maxValue) maxValue = value;
            if (value <= 0.015) continue;
            const alpha = Math.min(value * 1.5, 0.85);
            antsCtx.fillStyle = 'rgba(16, 185, 129, ' + alpha + ')';
            antsCtx.fillRect(i * GRID_SIZE, j * GRID_SIZE, GRID_SIZE, GRID_SIZE);
        }
    }
    return maxValue;
}

// ===== Draw Obstacles =====
function drawObstacles() {
    for (const obs of obstacles) {
        antsCtx.fillStyle = '#2D3748';
        antsCtx.beginPath();
        antsCtx.arc(obs.x, obs.y, obs.radius, 0, Math.PI * 2);
        antsCtx.fill();

        // Draw border
        antsCtx.strokeStyle = '#4A5568';
        antsCtx.lineWidth = 2;
        antsCtx.stroke();
    }
}

// ===== Draw Nest and Food =====
// Halo doux (dégradé radial) + disque + label.
function drawHalo(x, y, radius, color) {
    const gradient = antsCtx.createRadialGradient(x, y, radius * 0.4, x, y, radius);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, 'rgba(30, 30, 30, 0)');
    antsCtx.fillStyle = gradient;
    antsCtx.beginPath();
    antsCtx.arc(x, y, radius, 0, Math.PI * 2);
    antsCtx.fill();
}

function drawNestAndFood() {
    // Halo doux
    drawHalo(nest.x, nest.y, 44, 'rgba(74, 85, 104, 0.35)');
    drawHalo(food.x, food.y, 44, 'rgba(245, 158, 11, 0.3)');

    // Nest
    antsCtx.fillStyle = '#4A5568';
    antsCtx.beginPath();
    antsCtx.arc(nest.x, nest.y, 20, 0, Math.PI * 2);
    antsCtx.fill();
    antsCtx.fillStyle = '#FFFFFF';
    antsCtx.font = '14px Montserrat';
    antsCtx.textAlign = 'center';
    antsCtx.textBaseline = 'middle';
    antsCtx.fillText('Nest', nest.x, nest.y);

    // Food
    antsCtx.fillStyle = '#F59E0B';
    antsCtx.beginPath();
    antsCtx.arc(food.x, food.y, 20, 0, Math.PI * 2);
    antsCtx.fill();
    antsCtx.fillStyle = '#FFFFFF';
    antsCtx.font = '14px Montserrat';
    antsCtx.textAlign = 'center';
    antsCtx.textBaseline = 'middle';
    antsCtx.fillText('Food', food.x, food.y);
}

// ===== Stats =====
function updateDeliveriesDom() {
    const el = document.getElementById('ants-deliveries');
    if (el) el.textContent = 'Deliveries: ' + deliveries;
}

function updateAntsCountDom() {
    const el = document.getElementById('ants-count');
    if (el) el.textContent = 'Ants: ' + NUM_ANTS;
}

function updateMaxPheromoneDom(maxValue) {
    const el = document.getElementById('ants-max-pheromone');
    if (el) el.textContent = 'Max pheromone: ' + maxValue.toFixed(2);
}

// ===== Une frame de simulation (partagée boucle / step / reduced-motion) =====
function simulateFrame() {
    // Clear canvas : fond sombre uni
    antsCtx.fillStyle = '#1E1E1E';
    antsCtx.fillRect(0, 0, worldWidth, worldHeight);

    const maxValue = drawPheromones();
    drawObstacles();
    drawNestAndFood();

    // Update ants
    for (const ant of ants) {
        ant.update();
    }

    // Draw ants
    for (const ant of ants) {
        ant.draw();
    }

    // Evaporate pheromones
    evaporatePheromones();

    // Stats
    updateMaxPheromoneDom(maxValue);
}

// ===== Main Animation Loop =====
function animateAnts(timestamp) {
    if (!isRunning) {
        rafId = null;
        return;
    }

    const deltaTime = timestamp - lastTime;
    if (deltaTime < 16) { // ~60fps
        rafId = requestAnimationFrame(animateAnts);
        return;
    }
    lastTime = timestamp;

    simulateFrame();

    // Continue animation
    rafId = requestAnimationFrame(animateAnts);
}

// ===== Loop Management =====
// Annule la frame déjà planifiée : sinon elle s'exécute après un reset/pause,
// voit isRunning === true et relance une seconde boucle requestAnimationFrame.
function stopAntsLoop() {
    if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
}

function startAntsLoop() {
    stopAntsLoop();
    lastTime = 0;
    rafId = requestAnimationFrame(animateAnts);
}

// Image fixe de la simulation : mode prefers-reduced-motion, pause et resize.
function drawStaticFrame() {
    antsCtx.fillStyle = '#1E1E1E';
    antsCtx.fillRect(0, 0, worldWidth, worldHeight);
    drawPheromones();
    drawObstacles();
    drawNestAndFood();
    for (const ant of ants) {
        ant.draw();
    }
}

// ===== Drag des éléments (souris ET tactile via pointer events) =====
function canvasPoint(e) {
    const rect = antsCanvas.getBoundingClientRect();
    return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
}

function hitDragTarget(x, y) {
    if (Math.hypot(x - nest.x, y - nest.y) <= 24) return { kind: 'nest' };
    if (Math.hypot(x - food.x, y - food.y) <= 24) return { kind: 'food' };
    for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i];
        if (Math.hypot(x - obs.x, y - obs.y) <= obs.radius + 6) {
            return { kind: 'obstacle', index: i };
        }
    }
    return null;
}

function clampTo(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function moveDraggedTo(x, y) {
    if (dragging.kind === 'nest') {
        nest.x = clampTo(x, 25, worldWidth - 25);
        nest.y = clampTo(y, 25, worldHeight - 25);
    } else if (dragging.kind === 'food') {
        food.x = clampTo(x, 25, worldWidth - 25);
        food.y = clampTo(y, 25, worldHeight - 25);
    } else {
        const obs = obstacles[dragging.index];
        if (obs) {
            obs.x = clampTo(x, obs.radius + 4, worldWidth - obs.radius - 4);
            obs.y = clampTo(y, obs.radius + 4, worldHeight - obs.radius - 4);
        }
    }
    // En pause (ou reduced-motion), rafraîchit l'image fixe tout de suite.
    if (!isRunning) drawStaticFrame();
}

function handleAntsPointerDown(e) {
    const point = canvasPoint(e);
    const hit = hitDragTarget(point.x, point.y);
    if (!hit) return;
    dragging = hit;
    antsCanvas.style.cursor = 'grabbing';
    try {
        if (antsCanvas.setPointerCapture) antsCanvas.setPointerCapture(e.pointerId);
    } catch (err) { /* setPointerCapture peut lever si le pointeur est parti */ }
    if (e.preventDefault) e.preventDefault();
}

function handleAntsPointerMove(e) {
    const point = canvasPoint(e);
    if (dragging) {
        moveDraggedTo(point.x, point.y);
        return;
    }
    const hit = hitDragTarget(point.x, point.y);
    antsCanvas.style.cursor = hit ? 'grab' : 'default';
}

function handleAntsPointerUp() {
    if (dragging) {
        dragging = null;
        antsCanvas.style.cursor = 'default';
    }
}

// ===== Setup Function =====
function setupAnts() {
    // Get canvas container
    const container = document.getElementById('ants-canvas');
    if (!container) {
        console.warn('Ants canvas container not found.');
        return;
    }

    // Create canvas
    antsCanvas = document.createElement('canvas');
    antsCanvas.width = container.clientWidth;
    antsCanvas.height = 500;
    container.appendChild(antsCanvas);
    antsCtx = antsCanvas.getContext('2d');

    // Drag des éléments : pointer events (souris + tactile)
    antsCanvas.addEventListener('pointerdown', handleAntsPointerDown);
    antsCanvas.addEventListener('pointermove', handleAntsPointerMove);
    antsCanvas.addEventListener('pointerup', handleAntsPointerUp);
    antsCanvas.addEventListener('pointercancel', handleAntsPointerUp);

    // Set world dimensions
    worldWidth = antsCanvas.width;
    worldHeight = antsCanvas.height;

    // Initialize simulation (layoutWorld positionne nest/food/obstacles)
    layoutWorld();
    initPheromones();
    initAnts();

    // Stats
    updateDeliveriesDom();
    updateAntsCountDom();
    updateMaxPheromoneDom(0);

    // Start animation
    lastTime = 0;
    if (REDUCED) {
        // prefers-reduced-motion : une frame statique, pas de boucle.
        isRunning = false;
        drawStaticFrame();
        updateToggleButton();
    } else {
        isRunning = true;
        startAntsLoop();
    }
}

// ===== Reset Function =====
function resetAnts() {
    if (!antsCanvas) return;

    // Annule la frame déjà planifiée avant de relancer : sinon elle s'exécute
    // après le reset, voit isRunning === true et duplique la boucle rAF.
    stopAntsLoop();
    isRunning = false;

    // Reinitialize
    deliveries = 0;
    layoutWorld();
    initPheromones();
    initAnts();

    updateDeliveriesDom();
    updateAntsCountDom();
    updateMaxPheromoneDom(0);

    lastTime = 0;
    if (REDUCED) {
        // prefers-reduced-motion : une frame statique, pas de boucle.
        drawStaticFrame();
        updateToggleButton();
    } else {
        isRunning = true;
        updateToggleButton();
        startAntsLoop();
    }
}

// ===== Pause / Reprise =====
function toggleAnts() {
    if (!antsCanvas) return;
    isRunning = !isRunning;
    updateToggleButton();
    if (isRunning) {
        if (REDUCED) {
            // prefers-reduced-motion : une frame statique, pas de boucle.
            drawStaticFrame();
        } else {
            startAntsLoop();
        }
    } else {
        // La pause annule aussi la frame déjà planifiée.
        stopAntsLoop();
    }
}

// ===== Step : met en pause et avance d'exactement une frame =====
function stepAnts() {
    if (!antsCanvas) return;
    if (isRunning) {
        isRunning = false;
        stopAntsLoop();
        updateToggleButton();
    }
    simulateFrame();
}

function updateToggleButton() {
    const btn = document.getElementById('ants-toggle');
    if (!btn) return;
    btn.innerHTML = isRunning
        ? '<i class="fas fa-pause"></i> Pause'
        : '<i class="fas fa-play"></i> Resume';
}

// ===== Handle Window Resize =====
function handleAntsResize() {
    if (!antsCanvas) return;

    const container = document.getElementById('ants-canvas');
    if (container) {
        antsCanvas.width = container.clientWidth;
        antsCanvas.height = 500;
        worldWidth = antsCanvas.width;
        worldHeight = antsCanvas.height;

        // Le monde entier est recalculé en fractions, pas seulement worldWidth :
        // sinon la nourriture reste à une position absolue périmée.
        layoutWorld();
        initPheromones();
        for (const ant of ants) {
            ant.x = Math.max(0, Math.min(worldWidth, ant.x));
            ant.y = Math.max(0, Math.min(worldHeight, ant.y));
        }

        // Redraw
        if (!isRunning) {
            drawStaticFrame();
        }
    }
}

// ===== Initialize =====
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        setupAnts();
        window.addEventListener('resize', handleAntsResize);
    });
} else {
    setupAnts();
    window.addEventListener('resize', handleAntsResize);
}

// Make resetAnts / toggleAnts / stepAnts available globally (appelés par les onclick= du HTML)
window.resetAnts = resetAnts;
window.toggleAnts = toggleAnts;
window.stepAnts = stepAnts;
// Capteurs ACO exposés : lisibles/testables depuis l'extérieur (fonction pure)
window.antsSenseDirection = senseDirection;

// Slider de vitesse des fourmis
document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'ants-speed') {
        ANT_SPEED = parseFloat(e.target.value);
    }
});

})();
