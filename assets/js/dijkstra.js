// ===== Dijkstra's Algorithm Visualizer =====
// Enveloppé dans une IIFE : `projects.html` charge aussi ants.js, et les deux
// scripts classiques partagent la portée globale — deux `let` du même nom et
// le second script échoue silencieusement.
(function () {

// Canvas and context
let dijkstraCanvas, dijkstraCtx;

// Graph data
let nodes = [];
let edges = [];
let selectedNode = null;
let isAddingEdge = false;
let startNode = null;
let endNode = null;
let selectedEdge = null;

// Mode d'édition du prochain clic : 'start', 'end' ou null.
// M1 : start/end étaient fixés à l'init et jamais modifiables.
let mode = null;

// Node and edge styles
const NODE_RADIUS = 20;
const NODE_COLOR = '#2563EB';
const NODE_HOVER_COLOR = '#3B82F6';
const NODE_START_COLOR = '#10B981';
const NODE_END_COLOR = '#EF4444';
const NODE_VISITED_COLOR = '#8B5CF6';
const EDGE_COLOR = '#4A5568';
const EDGE_SELECTED_COLOR = '#60A5FA';
const EDGE_WEIGHT_COLOR = '#E0E0E0';
const EDGE_DISC_COLOR = '#0D0D0D';
const PATH_COLOR = '#F59E0B';
const PATH_WIDTH = 4;
const BG_COLOR = '#1E1E1E';
const GRID_DOT_COLOR = 'rgba(255, 255, 255, 0.06)';

// Animation state
let isAnimating = false;
let animationQueue = [];
let animationIndex = 0;
let animationDelay = 1000; // ms entre deux étapes, réglable via le slider
// Distances courantes accumulées pendant l'animation (affichées sur les nœuds)
let animationDistances = {};

// Drag d'un nœud : mousedown → mousemove → mouseup
let dragNode = null;
let dragMoved = false;
let suppressClick = false; // un drag ne doit pas se terminer par un click (ajout de nœud)

// Listeners : attachés une seule fois. initDijkstra est rappelé par le bouton
// Reset, et réattacher les handlers à chaque appel multiplierait les clics.
let listenersCanvas = null;

// ===== Node Class =====
class Node {
    constructor(x, y, id) {
        this.x = x;
        this.y = y;
        this.id = id;
        this.connections = []; // Array of { node: Node, weight: number }
    }
    
    draw(isHovered = false, isStart = false, isEnd = false, isVisited = false) {
        dijkstraCtx.beginPath();
        dijkstraCtx.arc(this.x, this.y, NODE_RADIUS, 0, Math.PI * 2);
        
        // Determine node color
        let color = NODE_COLOR;
        if (isStart) color = NODE_START_COLOR;
        else if (isEnd) color = NODE_END_COLOR;
        else if (isVisited) color = NODE_VISITED_COLOR;
        else if (isHovered) color = NODE_HOVER_COLOR;
        
        dijkstraCtx.fillStyle = color;
        dijkstraCtx.fill();
        
        // Draw node ID
        dijkstraCtx.fillStyle = '#FFFFFF';
        dijkstraCtx.font = '12px Montserrat';
        dijkstraCtx.textAlign = 'center';
        dijkstraCtx.textBaseline = 'middle';
        dijkstraCtx.fillText(this.id, this.x, this.y);
        
        // Draw stroke
        dijkstraCtx.strokeStyle = '#FFFFFF';
        dijkstraCtx.lineWidth = 2;
        dijkstraCtx.stroke();
    }
    
    containsPoint(px, py) {
        const dx = px - this.x;
        const dy = py - this.y;
        return Math.sqrt(dx * dx + dy * dy) <= NODE_RADIUS;
    }
}

// ===== Edge Class =====
class Edge {
    constructor(node1, node2, weight) {
        this.node1 = node1;
        this.node2 = node2;
        this.weight = weight;
    }

    midpoint() {
        return {
            x: (this.node1.x + this.node2.x) / 2,
            y: (this.node1.y + this.node2.y) / 2
        };
    }

    draw(isPath = false, isSelected = false) {
        const mid = this.midpoint();
        const dx = this.node2.x - this.node1.x;
        const dy = this.node2.y - this.node1.y;
        const len = Math.hypot(dx, dy) || 1;
        // Courbure légère et déterministe : perpendiculaire à l'arête
        const curve = Math.min(24, len * 0.08);
        const controlX = mid.x - (dy / len) * curve;
        const controlY = mid.y + (dx / len) * curve;

        dijkstraCtx.beginPath();
        dijkstraCtx.moveTo(this.node1.x, this.node1.y);
        dijkstraCtx.quadraticCurveTo(controlX, controlY, this.node2.x, this.node2.y);

        dijkstraCtx.strokeStyle = isPath ? PATH_COLOR : (isSelected ? EDGE_SELECTED_COLOR : EDGE_COLOR);
        dijkstraCtx.lineWidth = isPath ? PATH_WIDTH : (isSelected ? 3 : 2);
        dijkstraCtx.stroke();

        // Poids dans un petit disque sombre : lisible sur l'arête
        dijkstraCtx.beginPath();
        dijkstraCtx.arc(mid.x, mid.y, 10, 0, Math.PI * 2);
        dijkstraCtx.fillStyle = EDGE_DISC_COLOR;
        dijkstraCtx.fill();
        dijkstraCtx.strokeStyle = isPath ? PATH_COLOR : (isSelected ? EDGE_SELECTED_COLOR : EDGE_COLOR);
        dijkstraCtx.lineWidth = 1;
        dijkstraCtx.stroke();

        dijkstraCtx.fillStyle = isPath ? '#FCD34D' : EDGE_WEIGHT_COLOR;
        dijkstraCtx.font = '11px Montserrat';
        dijkstraCtx.textAlign = 'center';
        dijkstraCtx.textBaseline = 'middle';
        dijkstraCtx.fillText(this.weight.toString(), mid.x, mid.y);
    }
}

// ===== Dijkstra's Algorithm =====
function dijkstra(start, end) {
    if (!start || !end) return [];
    
    // Reset distances and previous nodes
    const distances = {};
    const previous = {};
    const visited = new Set();
    const queue = [];
    
    // Initialize distances
    nodes.forEach(node => {
        distances[node.id] = node === start ? 0 : Infinity;
        previous[node.id] = null;
        queue.push(node);
    });
    
    // Animation steps
    animationQueue = [];
    
    // Main loop
    while (queue.length > 0) {
        // Find node with smallest distance
        let current = queue.reduce((minNode, node) => 
            distances[node.id] < distances[minNode.id] ? node : minNode, queue[0]);
        
        // If we've reached the end, stop
        if (current === end) break;
        
        // Remove current from queue
        queue.splice(queue.indexOf(current), 1);
        visited.add(current.id);
        
        // Add visit step to animation (avec la distance courante)
        animationQueue.push({
            type: 'visit',
            node: current.id,
            distance: distances[current.id]
        });
        
        // Update distances for neighbors
        current.connections.forEach(connection => {
            const neighbor = connection.node;
            const alt = distances[current.id] + connection.weight;
            
            if (alt < distances[neighbor.id]) {
                distances[neighbor.id] = alt;
                previous[neighbor.id] = current;
                
                // Add update step to animation
                animationQueue.push({ 
                    type: 'update', 
                    node: neighbor.id,
                    distance: alt
                });
            }
        });
    }
    
    // Reconstruct path
    const path = [];
    let current = end;
    while (current) {
        path.unshift(current);
        current = previous[current.id];
    }
    
        // Add path to animation
    if (path.length > 1) {
        const pathEdges = [];
        for (let i = 0; i < path.length - 1; i++) {
            const edge = edges.find(e =>
                (e.node1 === path[i] && e.node2 === path[i + 1]) ||
                (e.node1 === path[i + 1] && e.node2 === path[i]));
            if (edge) {
                pathEdges.push(edge);
            }
        }
        animationQueue.push({
            type: 'path',
            edges: pathEdges,
            nodes: path,
            cost: distances[end.id]
        });
    }

    return path;
}

// ===== Drawing Functions =====

// Fond sombre + grille de fond discrète (points)
function drawBackground() {
    dijkstraCtx.fillStyle = BG_COLOR;
    dijkstraCtx.fillRect(0, 0, dijkstraCanvas.width, dijkstraCanvas.height);
    dijkstraCtx.fillStyle = GRID_DOT_COLOR;
    for (let gx = 20; gx < dijkstraCanvas.width; gx += 40) {
        for (let gy = 20; gy < dijkstraCanvas.height; gy += 40) {
            dijkstraCtx.fillRect(gx - 1, gy - 1, 2, 2);
        }
    }
}

// Distance point → segment [a,b]
function pointSegmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function findEdgeAt(x, y) {
    return edges.find(edge =>
        pointSegmentDistance(x, y, edge.node1.x, edge.node1.y, edge.node2.x, edge.node2.y) <= 10);
}

// Flèches directionnelles sur les arêtes du chemin start→end
function drawPathArrows(step) {
    if (!step || !step.nodes || step.nodes.length < 2) return;
    dijkstraCtx.fillStyle = PATH_COLOR;
    for (let i = 0; i < step.nodes.length - 1; i++) {
        const p1 = step.nodes[i];
        const p2 = step.nodes[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        // pointe à 55% de l'arête, dans le sens p1 → p2
        const tipX = p1.x + ux * len * 0.55;
        const tipY = p1.y + uy * len * 0.55;
        const backX = tipX - ux * 10;
        const backY = tipY - uy * 10;
        dijkstraCtx.beginPath();
        dijkstraCtx.moveTo(tipX, tipY);
        dijkstraCtx.lineTo(backX - uy * 4.5, backY + ux * 4.5);
        dijkstraCtx.lineTo(backX + uy * 4.5, backY - ux * 4.5);
        dijkstraCtx.closePath();
        dijkstraCtx.fill();
    }
}

// Distance courante affichée sous chaque nœud visité pendant l'animation
function drawDistanceLabels() {
    dijkstraCtx.fillStyle = '#A0AEC0';
    dijkstraCtx.font = '11px Montserrat';
    dijkstraCtx.textAlign = 'center';
    dijkstraCtx.textBaseline = 'top';
    nodes.forEach(node => {
        const d = animationDistances[node.id];
        if (d === undefined) return;
        dijkstraCtx.fillText(String(d), node.x, node.y + NODE_RADIUS + 14);
    });
}

function drawGraph() {
    // Clear canvas + grille de fond
    drawBackground();

    // Draw edges
    const pathStep = animationQueue.find(step => step.type === 'path');
    edges.forEach(edge => {
        const isPathEdge = pathStep ? pathStep.edges.includes(edge) : false;
        edge.draw(isPathEdge, edge === selectedEdge);
    });

    // Flèches du chemin déjà calculé
    if (pathStep) drawPathArrows(pathStep);

    // Draw nodes
    nodes.forEach(node => {
        const isStart = node === startNode;
        const isEnd = node === endNode;
        const isVisited = animationQueue.some(step =>
            step.type === 'visit' && step.node === node.id);
        const isHovered = selectedNode === node;

        node.draw(isHovered, isStart, isEnd, isVisited);
    });

    drawDistanceLabels();
}

function drawAnimationStep() {
    if (animationIndex >= animationQueue.length) {
        isAnimating = false;
        setButtonsDisabled(false);
        return;
    }

    const step = animationQueue[animationIndex];

    // Clear canvas + grille de fond
    drawBackground();

    // Accumule les distances au fil des étapes
    if (step.type === 'visit' || step.type === 'update') {
        animationDistances[step.node] = step.distance;
    }

    // Draw all edges
    edges.forEach(edge => {
        const isPathEdge = step.type === 'path' && step.edges.includes(edge);
        edge.draw(isPathEdge, edge === selectedEdge);
    });

    // Flèches directionnelles sur le chemin trouvé
    if (step.type === 'path') {
        drawPathArrows(step);
    }

    // Draw nodes with animation state
    nodes.forEach(node => {
        const isStart = node === startNode;
        const isEnd = node === endNode;
        const isVisited = animationQueue.slice(0, animationIndex + 1).some(s =>
            s.type === 'visit' && s.node === node.id);
        const isHovered = selectedNode === node;

        node.draw(isHovered, isStart, isEnd, isVisited);
    });

    // Distances courantes sur les nœuds visités
    drawDistanceLabels();

    // Draw current step info
    dijkstraCtx.fillStyle = '#A0AEC0';
    dijkstraCtx.font = '14px Montserrat';
    dijkstraCtx.textAlign = 'center';

    if (step.type === 'visit') {
        dijkstraCtx.fillText('Visiting node ' + step.node, dijkstraCanvas.width / 2, 20);
    } else if (step.type === 'update') {
        dijkstraCtx.fillText('Updated distance to ' + step.node + ': ' + step.distance, dijkstraCanvas.width / 2, 20);
    } else if (step.type === 'path') {
        const ids = step.nodes ? step.nodes.map(n => n.id).join(' → ') : '';
        dijkstraCtx.fillText(
            'Shortest path: ' + ids + ' (cost ' + step.cost + ')',
            dijkstraCanvas.width / 2, 20
        );
    }

    animationIndex++;

    if (isAnimating) {
        setTimeout(drawAnimationStep, animationDelay);
    }
}

// ===== Toast inline (remplace les alert bloquants) =====
// Petit div inline dans .demo-canvas (#toast), auto-hide 2,5 s.
let toastTimer = null;

function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
        toast.classList.remove('show');
    }, 2500);
}

// ===== Start / End =====
function setStart(node) {
    startNode = node;
    if (endNode === node) endNode = null;
}

function setEnd(node) {
    endNode = node;
    if (startNode === node) startNode = null;
}

function updateModeButtons() {
    const startBtn = document.getElementById('btn-set-start');
    const endBtn = document.getElementById('btn-set-end');
    if (startBtn) startBtn.classList.toggle('active', mode === 'start');
    if (endBtn) endBtn.classList.toggle('active', mode === 'end');
}

// Active un mode : le prochain clic sur un nœud pose start ('start') ou end ('end').
// Re-cliquer sur le même bouton désactive le mode.
function setMode(m) {
    if (isAnimating) return;
    mode = (mode === m) ? null : m;
    isAddingEdge = false;
    selectedNode = null;
    updateModeButtons();
    drawGraph();
}

function setStartMode() { setMode('start'); }
function setEndMode() { setMode('end'); }

// ===== Node helpers =====
function createNodeAt(x, y) {
    const id = 'N' + (nodes.length + 1);
    const newNode = new Node(x, y, id);
    nodes.push(newNode);
    return newNode;
}

// Anti-doublon : deux nœuds ne peuvent être reliés qu'une fois.
function edgeExists(a, b) {
    return edges.some(e =>
        (e.node1 === a && e.node2 === b) || (e.node1 === b && e.node2 === a));
}

function connectNodes(from, to) {
    if (edgeExists(from, to)) {
        showToast('These nodes are already connected.');
        return null;
    }
    const weight = Math.floor(Math.random() * 10) + 1; // Random weight between 1-10
    const edge = new Edge(from, to, weight);
    edges.push(edge);

    // Add connection to both nodes
    from.connections.push({ node: to, weight });
    to.connections.push({ node: from, weight });
    return edge;
}

// ===== Suppression (nœud ou arête sélectionnée) =====
function removeEdge(edge) {
    const idx = edges.indexOf(edge);
    if (idx >= 0) edges.splice(idx, 1);
    // Nettoie les connexions des deux côtés
    edge.node1.connections = edge.node1.connections.filter(c => c.node !== edge.node2);
    edge.node2.connections = edge.node2.connections.filter(c => c.node !== edge.node1);
    if (selectedEdge === edge) selectedEdge = null;
}

function removeNode(node) {
    const idx = nodes.indexOf(node);
    if (idx >= 0) nodes.splice(idx, 1);
    // Supprime les arêtes qui touchent le nœud (et leurs connexions)
    edges.filter(e => e.node1 === node || e.node2 === node)
        .forEach(e => removeEdge(e));
    // Supprime les connexions des autres nœuds vers lui
    nodes.forEach(n => {
        n.connections = n.connections.filter(c => c.node !== node);
    });
    if (startNode === node) startNode = null;
    if (endNode === node) endNode = null;
    if (selectedNode === node) selectedNode = null;
}

function handleKeyDown(e) {
    if (!dijkstraCanvas) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    if (isAnimating) return;
    if (selectedNode) {
        removeNode(selectedNode);
        drawGraph();
    } else if (selectedEdge) {
        removeEdge(selectedEdge);
        drawGraph();
    }
}

// ===== Poids d'une arête éditable au double-clic =====
function editEdgeWeight(edge) {
    const raw = window.prompt('Edge weight?', String(edge.weight));
    if (raw === null) return; // annulé
    const weight = parseFloat(raw);
    if (isNaN(weight) || weight <= 0) {
        showToast('Enter a positive number for the weight.');
        return;
    }
    edge.weight = weight;
    // Met à jour les connexions des deux côtés : c'est elles que
    // dijkstra() lit, une seule mise à jour fausserait un des sens.
    const c1 = edge.node1.connections.find(c => c.node === edge.node2);
    const c2 = edge.node2.connections.find(c => c.node === edge.node1);
    if (c1) c1.weight = weight;
    if (c2) c2.weight = weight;
    drawGraph();
}

// ===== Event Handlers =====
function canvasPoint(e) {
    const rect = dijkstraCanvas.getBoundingClientRect();
    return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
}

function handleCanvasClick(e) {
    if (isAnimating) return;

    // Un drag vient de se terminer : le click du navigateur ne doit
    // rien faire (sinon il ajouterait un nœud au point de relâchement).
    if (suppressClick) {
        suppressClick = false;
        return;
    }

    const point = canvasPoint(e);

    // Mode Set Start / Set End : le prochain clic pose le point (support tactile).
    if (mode) {
        let node = nodes.find(node => node.containsPoint(point.x, point.y));
        if (!node) {
            node = createNodeAt(point.x, point.y);
        }
        if (mode === 'start') setStart(node);
        else setEnd(node);
        mode = null;
        updateModeButtons();
        drawGraph();
        return;
    }

    if (isAddingEdge && selectedNode) {
        // Find node to connect to
        const targetNode = nodes.find(node => node.containsPoint(point.x, point.y));
        if (targetNode && targetNode !== selectedNode) {
            connectNodes(selectedNode, targetNode);

            isAddingEdge = false;
            selectedNode = null;
            drawGraph();
        }
    } else {
        // Check if clicked on a node
        const node = nodes.find(node => node.containsPoint(point.x, point.y));
        if (node) {
            selectedNode = node;
            selectedEdge = null;

            drawGraph();
        } else {
            // Sur une arête : la sélectionner (Suppr la supprimera)
            const edge = findEdgeAt(point.x, point.y);
            if (edge) {
                selectedEdge = edge;
                selectedNode = null;
                drawGraph();
            } else {
                // Add new node
                const newNode = createNodeAt(point.x, point.y);
                selectedNode = newNode;
                selectedEdge = null;
                drawGraph();
            }
        }
    }
}

// Double-clic sur un nœud = nouveau point de départ ;
// double-clic sur une arête = poids éditable.
function handleCanvasDblClick(e) {
    if (isAnimating) return;

    const point = canvasPoint(e);
    const node = nodes.find(node => node.containsPoint(point.x, point.y));
    if (node) {
        setStart(node);
        drawGraph();
        return;
    }
    const edge = findEdgeAt(point.x, point.y);
    if (edge) {
        editEdgeWeight(edge);
    }
}

// Clic droit sur un nœud = nouvelle arrivée.
function handleContextMenu(e) {
    e.preventDefault();
    if (isAnimating) return;

    const point = canvasPoint(e);
    const node = nodes.find(node => node.containsPoint(point.x, point.y));
    if (node) {
        setEnd(node);
        drawGraph();
    }
}

// ===== Drag des nœuds =====
function handleMouseDown(e) {
    if (isAnimating) return;
    const point = canvasPoint(e);
    const node = nodes.find(n => n.containsPoint(point.x, point.y));
    if (node) {
        dragNode = node;
        dragMoved = false;
        dijkstraCanvas.style.cursor = 'grabbing';
    }
}

function handleCanvasMove(e) {
    if (isAnimating) return;

    const point = canvasPoint(e);

    // Déplacement du nœud saisi
    if (dragNode) {
        dragNode.x = Math.max(NODE_RADIUS, Math.min(dijkstraCanvas.width - NODE_RADIUS, point.x));
        dragNode.y = Math.max(NODE_RADIUS, Math.min(dijkstraCanvas.height - NODE_RADIUS, point.y));
        dragMoved = true;
        drawGraph();
        return;
    }

    // Check if hovering over a node
    const hoveredNode = nodes.find(node => node.containsPoint(point.x, point.y));
    if (hoveredNode !== selectedNode) {
        // Pendant la création d'une arête, le nœud source reste sélectionné :
        // sinon le premier mousemove hors nœud annule la sélection et le clic
        // suivant ne crée plus l'arête (bouton « Add Edge » inutilisable).
        if (!isAddingEdge) {
            selectedNode = hoveredNode;
            drawGraph();
        }
    }

    dijkstraCanvas.style.cursor = hoveredNode ? 'pointer' : 'default';
}

function handleMouseUp() {
    if (dragNode) {
        if (dragMoved) suppressClick = true; // le mouseup n'est pas un click
        dragNode = null;
        dijkstraCanvas.style.cursor = 'default';
    }
}

// ===== Boutons Run / Add Edge désactivés pendant l'animation =====
function setButtonsDisabled(disabled) {
    const runBtn = document.getElementById('btn-run-dijkstra');
    const addEdgeBtn = document.getElementById('btn-add-edge');
    if (runBtn) {
        if (disabled) runBtn.classList.add('disabled');
        else runBtn.classList.remove('disabled');
    }
    if (addEdgeBtn) {
        if (disabled) addEdgeBtn.classList.add('disabled');
        else addEdgeBtn.classList.remove('disabled');
    }
}

// ===== Public Functions =====
function initDijkstra() {
    dijkstraCanvas = document.getElementById('dijkstra-canvas');
    if (!dijkstraCanvas) return;
    
    dijkstraCtx = dijkstraCanvas.getContext('2d');
    
    // Set canvas size : le bitmap doit correspondre à la taille affichée.
    // Le parent .demo-canvas a un padding, donc son clientWidth (padding inclus)
    // est plus large que le canvas affiché par `width: 100%` (content-box) ;
    // getBoundingClientRect() donne la vraie taille d'affichage. Le rect se
    // lit AVANT de changer width.
    dijkstraCanvas.width = Math.round(dijkstraCanvas.getBoundingClientRect().width);
    dijkstraCanvas.height = 500;
    
    // Add event listeners : une seule fois pour un même canvas.
    if (listenersCanvas !== dijkstraCanvas) {
        dijkstraCanvas.addEventListener('click', handleCanvasClick);
        dijkstraCanvas.addEventListener('mousemove', handleCanvasMove);
        dijkstraCanvas.addEventListener('mousedown', handleMouseDown);
        dijkstraCanvas.addEventListener('mouseup', handleMouseUp);
        dijkstraCanvas.addEventListener('dblclick', handleCanvasDblClick);
        dijkstraCanvas.addEventListener('contextmenu', handleContextMenu);
        listenersCanvas = dijkstraCanvas;
    }
    
    // animationDelay démarre à la valeur du slider (2000 → rapide, 100 → lent)
    const speedSlider = document.getElementById('dijkstra-speed');
    if (speedSlider) animationDelay = 2100 - parseInt(speedSlider.value, 10);
    
    // Initialize with some nodes
    nodes = [];
    edges = [];
    selectedNode = null;
    isAddingEdge = false;
    startNode = null;
    endNode = null;
    mode = null;
    updateModeButtons();
    selectedEdge = null;
    dragNode = null;
    suppressClick = false;
    animationDistances = {};
    isAnimating = false;
    setButtonsDisabled(false);
    animationQueue = [];
    animationIndex = 0;
    
    // Add some default nodes — en fractions du canvas : sur un canvas étroit
    // (mobile ~308px), des coordonnées absolues prévues pour 800px mettaient
    // B et D hors du cadre. À 800x500, ces fractions redonnent exactement
    // A(100,100) B(300,100) C(200,300) D(400,300).
    const w = dijkstraCanvas.width;
    const h = dijkstraCanvas.height;
    const node1 = new Node(0.125 * w, 0.2 * h, 'A');
    const node2 = new Node(0.375 * w, 0.2 * h, 'B');
    const node3 = new Node(0.25 * w, 0.6 * h, 'C');
    const node4 = new Node(0.5 * w, 0.6 * h, 'D');
    nodes.push(node1, node2, node3, node4);
    
    // Add some default edges
    const edge1 = new Edge(node1, node2, 4);
    const edge2 = new Edge(node1, node3, 2);
    const edge3 = new Edge(node2, node3, 1);
    const edge4 = new Edge(node2, node4, 5);
    const edge5 = new Edge(node3, node4, 3);
    edges.push(edge1, edge2, edge3, edge4, edge5);
    
    // Add connections
    node1.connections.push({ node: node2, weight: 4 });
    node1.connections.push({ node: node3, weight: 2 });
    node2.connections.push({ node: node1, weight: 4 });
    node2.connections.push({ node: node3, weight: 1 });
    node2.connections.push({ node: node4, weight: 5 });
    node3.connections.push({ node: node1, weight: 2 });
    node3.connections.push({ node: node2, weight: 1 });
    node3.connections.push({ node: node4, weight: 3 });
    node4.connections.push({ node: node2, weight: 5 });
    node4.connections.push({ node: node3, weight: 3 });
    
    // Set start and end nodes
    startNode = node1;
    endNode = node4;
    
    // Draw initial graph
    drawGraph();
}

function addNodeDijkstra() {
    if (isAnimating) return;
    isAddingEdge = false;
    selectedNode = null;
}

function addEdgeDijkstra() {
    if (isAnimating) return;
    if (selectedNode) {
        isAddingEdge = true;
    } else {
        showToast('Click a node first, then "Add Edge".');
    }
}

function runDijkstra() {
    if (isAnimating) return;
    if (!startNode || !endNode) {
        showToast('Set a start and an end node first (double-click / right-click a node, or the Set Start / Set End buttons).');
        return;
    }

    isAnimating = true;
    setButtonsDisabled(true);
    animationIndex = 0;
    animationDistances = {};
    const path = dijkstra(startNode, endNode);

    if (path.length < 2) {
        // Graphe déconnecté : un message clair plutôt qu'une animation muette.
        isAnimating = false;
        setButtonsDisabled(false);
        if (startNode === endNode) {
            showToast('Start and end are the same node.');
        } else {
            showToast('No path found between the start and end nodes.');
        }
        drawGraph();
        return;
    }

    drawAnimationStep();
}

// Génère un graphe aléatoire avec 6 à 9 nœuds
function randomGraphDijkstra() {
    if (isAnimating) return;
    if (!dijkstraCanvas) return; // rien à dessiner sans canvas
    
    nodes = [];
    edges = [];
    selectedNode = null;
    isAddingEdge = false;
    startNode = null;
    endNode = null;
    mode = null;
    updateModeButtons();
    selectedEdge = null;
    animationDistances = {};
    animationQueue = [];
    animationIndex = 0;
    
    const count = 6 + Math.floor(Math.random() * 4); // 6 à 9 nœuds
    const w = dijkstraCanvas.width;
    const h = dijkstraCanvas.height;
    // Distance minimale entre nœuds : sinon les labels se superposent
    // et le graphe est illisible.
    const MIN_NODE_DISTANCE = 2 * NODE_RADIUS + 24;

    const placed = [];
    for (let i = 0; i < count; i++) {
        let x = 0, y = 0, ok = false, tries = 0;
        while (!ok && tries < 300) {
            x = 50 + Math.random() * (w - 100);
            y = 50 + Math.random() * (h - 100);
            ok = placed.every(p =>
                Math.hypot(p.x - x, p.y - y) >= MIN_NODE_DISTANCE);
            tries++;
        }
        placed.push({ x, y });
        nodes.push(new Node(x, y, String.fromCharCode(65 + i)));
    }
    
    // Connecter chaque nœud à au moins un voisin proche pour garantir la connexité
    for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        if (!edgeExists(nodes[i], nodes[j])) {
            connectNodes(nodes[i], nodes[j]);
        }
    }
    
    // Ajouter quelques arêtes supplémentaires aléatoires
    const extra = 3 + Math.floor(Math.random() * 4);
    for (let k = 0; k < extra; k++) {
        const a = Math.floor(Math.random() * count);
        const b = Math.floor(Math.random() * count);
        if (a !== b && !edgeExists(nodes[a], nodes[b])) {
            connectNodes(nodes[a], nodes[b]);
        }
    }
    
    startNode = nodes[0];
    endNode = nodes[count - 1];
    drawGraph();
}

// Efface le chemin affiché sans toucher au graphe
function clearPathDijkstra() {
    if (isAnimating) return;
    animationQueue = [];
    animationIndex = 0;
    animationDistances = {};
    drawGraph();
}

// Touche Suppr : supprime le nœud/l'arête sélectionné(e)
document.addEventListener('keydown', handleKeyDown);

// Initialize when DOM is loaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDijkstra);
} else {
    initDijkstra();
}

// Handle window resize
window.addEventListener('resize', () => {
    if (!dijkstraCanvas) return;
    // La taille affichée se lit avant tout changement de width (C3), puis les
    // coordonnées des nœuds sont rescalées proportionnellement pour rester
    // dans le nouveau canvas (S9).
    const oldWidth = dijkstraCanvas.width;
    const rect = dijkstraCanvas.getBoundingClientRect();
    const newWidth = Math.round(rect.width);
    if (newWidth === oldWidth) return;
    dijkstraCanvas.width = newWidth;
    dijkstraCanvas.height = 500;
    if (oldWidth > 0) {
        const factor = newWidth / oldWidth;
        nodes.forEach(node => {
            node.x = Math.max(NODE_RADIUS, Math.min(newWidth - NODE_RADIUS, node.x * factor));
        });
    }
    if (!isAnimating) {
        drawGraph();
    }
});

// ===== Fonctions globales pour les onclick= du HTML =====
window.initDijkstra = initDijkstra;
window.addNodeDijkstra = addNodeDijkstra;
window.addEdgeDijkstra = addEdgeDijkstra;
window.runDijkstra = runDijkstra;
window.randomGraphDijkstra = randomGraphDijkstra;
window.clearPathDijkstra = clearPathDijkstra;
window.setStartMode = setStartMode;
window.setEndMode = setEndMode;

// Slider de vitesse d'animation
document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'dijkstra-speed') {
        // 2000 → rapide (100ms), 100 → lent (2000ms) : on inverse
        animationDelay = 2100 - parseInt(e.target.value, 10);
    }
});

})();
