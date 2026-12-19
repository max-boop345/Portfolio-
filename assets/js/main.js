// ===== Main JavaScript =====

// Signal « JS actif » pour le CSS : html.js [data-aos] part masqué et ne se
// révèle qu'au scroll via .aos-animate. Sans JS (pas de classe), le contenu
// reste visible — dégradation gracieuse. À poser en premier, avant tout le
// reste, pour éviter un flash de contenu non masqué.
document.documentElement.classList.add('js');

// Respect de prefers-reduced-motion : les animations JS se contentent d'un
// état statique quand l'utilisateur demande moins de mouvement.
const REDUCED_MOTION = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ===== Loading Screen =====
window.addEventListener('load', () => {
    const loader = document.querySelector('.loader');
    if (loader) {
        setTimeout(() => {
            loader.classList.add('hidden');
            document.body.style.overflow = 'auto';
            
            // Initialize animations
            initScrollAnimations();
            
            // Initialize typed text
            initTypedText();
        }, 1500);
    }
});

// Prevent scrolling while loading — seulement si un loader existe pour la lever.
// `projects.html` n'en a pas : verrouiller sans condition y bloquait la page.
if (document.querySelector('.loader')) {
    document.body.style.overflow = 'hidden';
}

// ===== Mobile Navigation Toggle =====
const hamburger = document.querySelector('.hamburger');
const navLinks = document.querySelector('.nav-links');

if (hamburger && navLinks) {
    hamburger.addEventListener('click', () => {
        hamburger.classList.toggle('active');
        navLinks.classList.toggle('active');
    });
}

// ===== Close Mobile Menu on Link Click =====
const navLinksAll = document.querySelectorAll('.nav-links a');

navLinksAll.forEach(link => {
    link.addEventListener('click', () => {
        if (navLinks.classList.contains('active')) {
            navLinks.classList.remove('active');
            hamburger.classList.remove('active');
        }
    });
});

// ===== Navbar Scroll Effect =====
const navbar = document.querySelector('.navbar');

if (navbar) {
    window.addEventListener('scroll', () => {
        if (window.scrollY > 50) {
            navbar.classList.add('scrolled');
        } else {
            navbar.classList.remove('scrolled');
        }
    });
}

// ===== Smooth Scroll for Anchor Links =====
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
    anchor.addEventListener('click', function(e) {
        e.preventDefault();
        const targetId = this.getAttribute('href');
        if (targetId === '#') return;
        
        const targetElement = document.querySelector(targetId);
        if (targetElement) {
            const navHeight = navbar ? navbar.offsetHeight : 0;
            const targetPosition = targetElement.offsetTop - navHeight;
            
            window.scrollTo({
                top: targetPosition,
                behavior: 'smooth'
            });
        }
    });
});

// ===== Typed.js Animation =====
function initTypedText() {
    const typedElement = document.querySelector('.typed-text');
    if (!typedElement) return;
    
    // Fallback hors ligne : si Typed.js n'est pas chargé, texte statique.
    // prefers-reduced-motion : texte statique, pas d'animation de frappe.
    if (REDUCED_MOTION || typeof Typed === 'undefined') {
        typedElement.textContent = 'ENPC Civil Engineering Student';
        return;
    }
    
    const typed = new Typed(typedElement, {
        strings: [
            'ENPC Civil Engineering Student',
            'Architecture Double Degree — ENSA Paris-Malaquais',
            'Structure & Parametric Design (Rhino / Grasshopper)',
            'Python & Numerical Simulation',
            'Seeking a 6-month structural internship — 2027'
        ],
        typeSpeed: 50,
        backSpeed: 30,
        loop: true,
        loopCount: Infinity,
        showCursor: true,
        cursorChar: '|',
        autoInsertCss: true
    });
}

// ===== Scroll Animations =====
function initScrollAnimations() {
    const animatedElements = document.querySelectorAll('[data-aos]');
    
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('aos-animate');
            }
        });
    }, {
        threshold: 0.1,
        rootMargin: '0px 0px -50px 0px'
    });
    
    animatedElements.forEach(el => {
        observer.observe(el);
    });
}

// ===== Form Submission =====
// Fallback mailto: si le client mail n'est pas configuré, on avertit.
const contactForm = document.getElementById('contact-form');

if (contactForm) {
    contactForm.addEventListener('submit', (e) => {
        // Le submit natif (method/enctype mailto) est remplacé par une
        // navigation explicite : selon les navigateurs, le corps text/plain
        // généré par le submit pouvait écraser ou dupliquer celui ci-dessous.
        e.preventDefault();
        const name = document.getElementById('name')?.value || '';
        const email = document.getElementById('email')?.value || '';
        const message = document.getElementById('message')?.value || '';
        const subject = encodeURIComponent(`Portfolio contact — ${name}`);
        const body = encodeURIComponent(`${message}\n\n— ${name} (${email})`);
        window.location.href = `mailto:maxime.novo-frelicot@enpc.fr?subject=${subject}&body=${body}`;
    });
}

// ===== Console Easter Egg =====
console.log('%c🚀 Maxime Novo Frelicot Portfolio', 'color: #2563EB; font-size: 20px; font-weight: bold;');
console.log('%cPassionate about MMC, Numerical Simulation, and Structural Analysis!', 'color: #10B981; font-size: 14px;');
