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

// Node and edge styles
const NODE_RADIUS = 20;
const NODE_COLOR = '#2563EB';
const NODE_HOVER_COLOR = '#3B82F6';
const NODE_START_COLOR = '#10B981';
const NODE_END_COLOR = '#EF4444';
const NODE_VISITED_COLOR = '#8B5CF6';
const EDGE_COLOR = '#4A5568';
const EDGE_WEIGHT_COLOR = '#A0AEC0';
const PATH_COLOR = '#F59E0B';
const PATH_WIDTH = 4;
const BG_COLOR = '#1E1E1E';

// Animation state
let isAnimating = false;
let animationQueue = [];
let animationIndex = 0;
let animationDelay = 1000; // ms entre deux étapes, réglable via le slider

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
    
    draw(isPath = false) {
        dijkstraCtx.beginPath();
        dijkstraCtx.moveTo(this.node1.x, this.node1.y);
        dijkstraCtx.lineTo(this.node2.x, this.node2.y);
        
        dijkstraCtx.strokeStyle = isPath ? PATH_COLOR : EDGE_COLOR;
        dijkstraCtx.lineWidth = isPath ? PATH_WIDTH : 2;
        dijkstraCtx.stroke();
        
        // Draw weight
        const midX = (this.node1.x + this.node2.x) / 2;
        const midY = (this.node1.y + this.node2.y) / 2;
        dijkstraCtx.fillStyle = EDGE_WEIGHT_COLOR;
        dijkstraCtx.font = '12px Montserrat';
        dijkstraCtx.textAlign = 'center';
        dijkstraCtx.textBaseline = 'middle';
        dijkstraCtx.fillText(this.weight.toString(), midX, midY);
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
        
        // Add visit step to animation
        animationQueue.push({ 
            type: 'visit', 
            node: current.id 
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
        animationQueue.push({ 
            type: 'path', 
            edges: []
        });
        
        for (let i = 0; i < path.length - 1; i++) {
            const edge = edges.find(e => 
                (e.node1 === path[i] && e.node2 === path[i + 1]) ||
                (e.node1 === path[i + 1] && e.node2 === path[i]));
            if (edge) {
                animationQueue[animationQueue.length - 1].edges.push(edge);
            }
        }
    }
    
    return path;
}

// ===== Drawing Functions =====
function drawGraph() {
    // Clear canvas
    dijkstraCtx.fillStyle = BG_COLOR;
    dijkstraCtx.fillRect(0, 0, dijkstraCanvas.width, dijkstraCanvas.height);
    
    // Draw edges
    edges.forEach(edge => {
        const isPathEdge = animationQueue.some(step => 
            step.type === 'path' && step.edges.includes(edge));
        edge.draw(isPathEdge);
    });
    
    // Draw nodes
    nodes.forEach(node => {
        const isStart = node === startNode;
        const isEnd = node === endNode;
        const isVisited = animationQueue.some(step => 
            step.type === 'visit' && step.node === node.id);
        const isHovered = selectedNode === node;
        
        node.draw(isHovered, isStart, isEnd, isVisited);
    });
}

function drawAnimationStep() {
    if (animationIndex >= animationQueue.length) {
        isAnimating = false;
        return;
    }
    
    const step = animationQueue[animationIndex];
    
    // Clear canvas
    dijkstraCtx.fillStyle = BG_COLOR;
    dijkstraCtx.fillRect(0, 0, dijkstraCanvas.width, dijkstraCanvas.height);
    
    // Draw all edges
    edges.forEach(edge => {
        const isPathEdge = step.type === 'path' && step.edges.includes(edge);
        edge.draw(isPathEdge);
    });
    
    // Draw nodes with animation state
    nodes.forEach(node => {
        const isStart = node === startNode;
        const isEnd = node === endNode;
        const isVisited = animationQueue.slice(0, animationIndex + 1).some(s => 
            s.type === 'visit' && s.node === node.id);
        const isHovered = selectedNode === node;
        
        node.draw(isHovered, isStart, isEnd, isVisited);
    });
    
    // Draw current step info
    dijkstraCtx.fillStyle = '#A0AEC0';
    dijkstraCtx.font = '14px Montserrat';
    dijkstraCtx.textAlign = 'center';
    
    if (step.type === 'visit') {
        dijkstraCtx.fillText('Visiting node ' + step.node, dijkstraCanvas.width / 2, 20);
    } else if (step.type === 'update') {
        dijkstraCtx.fillText('Updated distance to ' + step.node + ': ' + step.distance, dijkstraCanvas.width / 2, 20);
    } else if (step.type === 'path') {
        dijkstraCtx.fillText('Shortest path found!', dijkstraCanvas.width / 2, 20);
    }
    
    animationIndex++;
    
    if (isAnimating) {
        setTimeout(drawAnimationStep, animationDelay);
    }
}

// ===== Event Handlers =====
function handleCanvasClick(e) {
    if (isAnimating) return;
    
    const rect = dijkstraCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    if (isAddingEdge && selectedNode) {
        // Find node to connect to
        const targetNode = nodes.find(node => node.containsPoint(x, y));
        if (targetNode && targetNode !== selectedNode) {
            // Create edge
            const weight = Math.floor(Math.random() * 10) + 1; // Random weight between 1-10
            const edge = new Edge(selectedNode, targetNode, weight);
            edges.push(edge);
            
            // Add connection to both nodes
            selectedNode.connections.push({ node: targetNode, weight });
            targetNode.connections.push({ node: selectedNode, weight });
            
            isAddingEdge = false;
            selectedNode = null;
            drawGraph();
        }
    } else {
        // Check if clicked on a node
        const node = nodes.find(node => node.containsPoint(x, y));
        if (node) {
            selectedNode = node;
            
            // Set as start or end node
            if (!startNode) {
                startNode = node;
            } else if (!endNode) {
                endNode = node;
            }
            
            drawGraph();
        } else {
            // Add new node
            const id = 'N' + (nodes.length + 1);
            const newNode = new Node(x, y, id);
            nodes.push(newNode);
            selectedNode = newNode;
            drawGraph();
        }
    }
}

function handleCanvasMove(e) {
    if (isAnimating) return;
    
    const rect = dijkstraCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    // Check if hovering over a node
    const hoveredNode = nodes.find(node => node.containsPoint(x, y));
    if (hoveredNode !== selectedNode) {
        // Pendant la création d'une arête, le nœud source reste sélectionné :
        // sinon le premier mousemove hors nœud annule la sélection et le clic
        // suivant ne crée plus l'arête (bouton « Add Edge » inutilisable).
        if (!isAddingEdge) {
            selectedNode = hoveredNode;
            drawGraph();
        }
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
    isAnimating = false;
    animationQueue = [];
    animationIndex = 0;
    
    // Add some default nodes
    const node1 = new Node(100, 100, 'A');
    const node2 = new Node(300, 100, 'B');
    const node3 = new Node(200, 300, 'C');
    const node4 = new Node(400, 300, 'D');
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
        alert('Please select a node first by clicking on it.');
    }
}

function runDijkstra() {
    if (isAnimating) return;
    if (!startNode || !endNode) {
        alert('Please set start and end nodes by clicking on them.');
        return;
    }
    
    isAnimating = true;
    animationIndex = 0;
    dijkstra(startNode, endNode);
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
    animationQueue = [];
    animationIndex = 0;
    
    const count = 6 + Math.floor(Math.random() * 4); // 6 à 9 nœuds
    const w = dijkstraCanvas.width;
    const h = dijkstraCanvas.height;
    
    for (let i = 0; i < count; i++) {
        const x = 50 + Math.random() * (w - 100);
        const y = 50 + Math.random() * (h - 100);
        nodes.push(new Node(x, y, String.fromCharCode(65 + i)));
    }
    
    // Connecter chaque nœud à au moins un voisin proche pour garantir la connexité
    for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const weight = 1 + Math.floor(Math.random() * 10);
        const edge = new Edge(nodes[i], nodes[j], weight);
        edges.push(edge);
        nodes[i].connections.push({ node: nodes[j], weight });
        nodes[j].connections.push({ node: nodes[i], weight });
    }
    
    // Ajouter quelques arêtes supplémentaires aléatoires
    const extra = 3 + Math.floor(Math.random() * 4);
    for (let k = 0; k < extra; k++) {
        const a = Math.floor(Math.random() * count);
        const b = Math.floor(Math.random() * count);
        if (a !== b && !nodes[a].connections.some(c => c.node === nodes[b])) {
            const weight = 1 + Math.floor(Math.random() * 10);
            const edge = new Edge(nodes[a], nodes[b], weight);
            edges.push(edge);
            nodes[a].connections.push({ node: nodes[b], weight });
            nodes[b].connections.push({ node: nodes[a], weight });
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
    drawGraph();
}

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

// Slider de vitesse d'animation
document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'dijkstra-speed') {
        // 2000 → rapide (100ms), 100 → lent (2000ms) : on inverse
        animationDelay = 2100 - parseInt(e.target.value, 10);
    }
});

})();
