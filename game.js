// game.js (Advanced Hill Climb Edition)
const { Engine, World, Bodies, Body, Composite, Constraint } = Matter;

const CANVAS_WIDTH = window.innerHeight;
const CANVAS_HEIGHT = window.innerWidth;
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
canvas.width = CANVAS_WIDTH;
canvas.height = CANVAS_HEIGHT;

// --- Переменные ---
let engine, world;
let car = { body: null, wheelA: null, wheelB: null, driverHead: null };
let coins = parseInt(localStorage.getItem('hcr_coins')) || 0;
let fuel = 100;
let distance = 0;
let isGameOver = false;
let gameInterval;
let camera = { x: 0, y: 0 };
let terrainBodies = [];
let pickups = []; // Монеты и канистры
let particles = []; // Дым, искры
let stats = { dist: 0, coins: 0 };

// Тюнинг (сохраняется в память)
let tune = JSON.parse(localStorage.getItem('hcr_tune')) || { engine: 1, suspension: 1, tires: 1 };

// --- Генерация рельефа ---
function terrainFunction(x) {
    return Math.sin(x * 0.003) * 120 + Math.sin(x * 0.01) * 50 + Math.cos(x * 0.02) * 20;
}

function initPhysics() {
    if (engine) {
        World.clear(world);
        Engine.clear(engine);
    }
    engine = Engine.create();
    world = engine.world;
    engine.gravity.y = 1.2;

    terrainBodies = [];
    pickups = [];
    particles = [];

    const segmentWidth = 15;
    const groundBaseY = CANVAS_HEIGHT - 100;

    for (let x = -300; x < 20000; x += segmentWidth) {
        const y = groundBaseY + terrainFunction(x);
        const ground = Bodies.rectangle(x + segmentWidth/2, y + 250, segmentWidth, 500, { 
            isStatic: true, friction: 0.9, label: 'ground'
        });
        terrainBodies.push(ground);
        World.add(world, ground);

        // Генерация монет
        if (x > 800 && x % 300 === 0) {
            const coinValue = [5, 25, 100][Math.floor(Math.random()*3)];
            const coin = Bodies.circle(x, y - 50, 12, { isStatic: true, isSensor: true, label: 'coin', coinValue: coinValue });
            pickups.push(coin);
            World.add(world, coin);
        }
        // Генерация канистр
        if (x > 1200 && x % 1200 === 0) {
            const can = Bodies.rectangle(x, y - 40, 20, 30, { isStatic: true, isSensor: true, label: 'fuel' });
            pickups.push(can);
            World.add(world, can);
        }
    }
}

// --- Создание машины с физикой шеи ---
function createCar() {
    const startX = 200;
    const startY = CANVAS_HEIGHT - 250;

    // Шасси
    car.body = Bodies.rectangle(startX, startY, 100, 40, {
        density: 0.005, friction: 0.5, collisionFilter: { group: -1 }
    });

    // Колеса
    const wheelR = 22;
    car.wheelA = Bodies.circle(startX - 35, startY + 25, wheelR, {
        density: 0.01, friction: 1.0 * (1 + tune.tires*0.1), collisionFilter: { group: -1 }
    });
    car.wheelB = Bodies.circle(startX + 35, startY + 25, wheelR, {
        density: 0.01, friction: 1.0 * (1 + tune.tires*0.1), collisionFilter: { group: -1 }
    });

    // Подвеска (жесткость зависит от тюнинга)
    const stiffness = 0.2 + tune.suspension * 0.05;
    const axelA = Constraint.create({
        bodyA: car.body, pointA: { x: -35, y: 20 }, bodyB: car.wheelA, stiffness: stiffness, length: 10,
    });
    const axelB = Constraint.create({
        bodyA: car.body, pointA: { x: 35, y: 20 }, bodyB: car.wheelB, stiffness: stiffness, length: 10,
    });

    // Голова водителя (физика шеи)
    car.driverHead = Bodies.circle(startX, startY - 25, 12, {
        density: 0.01, friction: 0.5, collisionFilter: { group: -1 }
    });
    const neck = Constraint.create({
        bodyA: car.body, pointA: { x: 0, y: -20 }, bodyB: car.driverHead, stiffness: 0.4, length: 15,
    });

    Composite.add(world, [car.body, car.wheelA, car.wheelB, axelA, axelB, car.driverHead, neck]);
}

// --- Управление ---
let gasPressed = false;
let brakePressed = false;
document.getElementById('btn-gas').addEventListener('pointerdown', () => gasPressed = true);
document.getElementById('btn-gas').addEventListener('pointerup', () => gasPressed = false);
document.getElementById('btn-gas').addEventListener('pointerleave', () => gasPressed = false);
document.getElementById('btn-brake').addEventListener('pointerdown', () => brakePressed = true);
document.getElementById('btn-brake').addEventListener('pointerup', () => brakePressed = false);
document.getElementById('btn-brake').addEventListener('pointerleave', () => brakePressed = false);

// --- Игровой цикл ---
function gameLoop() {
    if (!engine) return;
    Engine.update(engine, 1000 / 60);

    if (!isGameOver) {
        const enginePower = -0.5 - (tune.engine * 0.05);
        
        if (gasPressed && fuel > 0) {
            Body.setAngularVelocity(car.wheelA, enginePower);
            Body.setAngularVelocity(car.wheelB, enginePower);
            fuel -= 0.12;
            
            // Частицы грязи от колес
            if (Math.random() < 0.3) {
                particles.push({
                    x: car.wheelA.position.x,
                    y: car.wheelA.position.y + 20,
                    vx: -Math.random() * 5 - 2,
                    vy: -Math.random() * 5,
                    life: 1,
                    color: 'brown',
                    size: 3
                });
            }
            if (fuel <= 0) { fuel = 0; endGame("OUT OF FUEL"); }
        }
        
        if (brakePressed) {
            Body.setAngularVelocity(car.wheelA, 0.4);
            Body.setAngularVelocity(car.wheelB, 0.4);
        }

        // Физика в воздухе (Газ/Тормоз наклоняют кузов)
        const isAirborne = !Matter.Query.ray(terrainBodies, car.body.position, { x: car.body.position.x, y: car.body.position.y + 30 }).length;
        if (isAirborne) {
            if (gasPressed) Body.applyForce(car.body, car.body.position, { x: 0, y: -0.01 });
            if (brakePressed) Body.applyForce(car.body, car.body.position, { x: 0, y: 0.01 });
        }

        // Сбор предметов
        for (let i = pickups.length - 1; i >= 0; i--) {
            const item = pickups[i];
            const dx = car.body.position.x - item.position.x;
            const dy = car.body.position.y - item.position.y;
            if (Math.sqrt(dx*dx + dy*dy) < 80) {
                if (item.label === 'coin') {
                    coins += item.coinValue;
                    stats.coins += item.coinValue;
                } else if (item.label === 'fuel') {
                    fuel = Math.min(100, fuel + 50);
                }
                World.remove(world, item);
                pickups.splice(i, 1);
            }
        }

        distance = Math.max(distance, Math.floor(car.body.position.x / 10));
        camera.x = car.body.position.x - CANVAS_WIDTH / 3;
        camera.y = car.body.position.y - CANVAS_HEIGHT / 1.5;

        // Проверка на переворот (проигрыш)
        if (Math.abs(car.body.angle) > Math.PI / 1.5) {
            endGame("DRIVER DOWN");
        }

        document.getElementById('game-coins').innerText = coins;
        document.getElementById('game-fuel').innerText = Math.floor(fuel);
        document.getElementById('game-dist').innerText = distance;
    }

    // ===== ОТРИСОВКА =====
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Фон-параллакс
    let skyGrad = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
    skyGrad.addColorStop(0, '#4facfe');
    skyGrad.addColorStop(1, '#00f2fe');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // Горы (дальний параллакс)
    ctx.fillStyle = '#8bc34a';
    for (let i = 0; i < 10; i++) {
        let mx = (i * 600 - camera.x * 0.1) % (CANVAS_WIDTH + 600);
        if (mx < -300) mx += CANVAS_WIDTH + 600;
        ctx.beginPath();
        ctx.moveTo(mx, CANVAS_HEIGHT - 100);
        ctx.lineTo(mx + 300, CANVAS_HEIGHT - 400);
        ctx.lineTo(mx + 600, CANVAS_HEIGHT - 100);
        ctx.fill();
    }

    ctx.save();
    ctx.translate(-camera.x, -camera.y);

    // Земля
    ctx.beginPath();
    ctx.moveTo(0, CANVAS_HEIGHT * 2);
    const startDrawX = Math.floor(camera.x) - 100;
    const endDrawX = startDrawX + CANVAS_WIDTH + 200;
    for (let x = startDrawX; x <= endDrawX; x += 10) {
        const y = CANVAS_HEIGHT - 100 + terrainFunction(x);
        if (x === startDrawX) ctx.lineTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.lineTo(endDrawX, CANVAS_HEIGHT * 2);
    ctx.closePath();
    ctx.fillStyle = '#4CAF50';
    ctx.fill();
    ctx.strokeStyle = '#2E7D32';
    ctx.lineWidth = 15;
    ctx.stroke();

    // Рисуем предметы
    pickups.forEach(item => {
        if (item.label === 'coin') {
            ctx.beginPath();
            ctx.arc(item.position.x, item.position.y, 12, 0, Math.PI * 2);
            ctx.fillStyle = '#FFD700';
            ctx.fill();
            ctx.strokeStyle = '#DAA520';
            ctx.lineWidth = 3;
            ctx.stroke();
            // Номинал
            ctx.fillStyle = '#000';
            ctx.font = 'bold 10px Arial';
            ctx.textAlign = 'center';
            ctx.fillText(item.coinValue, item.position.x, item.position.y + 4);
        } else if (item.label === 'fuel') {
            ctx.fillStyle = '#E74C3C';
            ctx.fillRect(item.position.x - 10, item.position.y - 15, 20, 30);
            ctx.strokeStyle = '#000';
            ctx.lineWidth = 2;
            ctx.strokeRect(item.position.x - 10, item.position.y - 15, 20, 30);
            ctx.fillStyle = '#F1C40F';
            ctx.fillRect(item.position.x + 2, item.position.y - 18, 6, 4);
            ctx.fillStyle = 'white';
            ctx.font = 'bold 8px Arial';
            ctx.fillText("FUEL", item.position.x, item.position.y);
        }
    });

    // Частицы (грязь)
    for (let i = particles.length - 1; i >= 0; i--) {
        let p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.5; // Гравитация
        p.life -= 0.02;
        if (p.life <= 0) {
            particles.splice(i, 1);
            continue;
        }
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
    }

    // Машина
    if (car.body) {
        // Тень
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.ellipse(car.body.position.x, car.body.position.y + 25, 60, 15, 0, 0, Math.PI * 2);
        ctx.fill();

        // Кузов
        ctx.save();
        ctx.translate(car.body.position.x, car.body.position.y);
        ctx.rotate(car.body.angle);
        ctx.fillStyle = '#E65100';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(-50, -20, 100, 40, 10);
        ctx.fill(); ctx.stroke();
        // Кабина
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.roundRect(-20, -45, 50, 25, 5);
        ctx.fill(); ctx.stroke();
        // Окно
        ctx.fillStyle = '#87CEEB';
        ctx.beginPath();
        ctx.roundRect(-15, -40, 40, 15, 3);
        ctx.fill();
        // Фара
        ctx.fillStyle = '#FFD700';
        ctx.beginPath();
        ctx.arc(45, -5, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Водитель (Билл)
        ctx.save();
        ctx.translate(car.driverHead.position.x, car.driverHead.position.y);
        // Голова
        ctx.fillStyle = '#FFCD94'; // Кожа
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        // Кепка (Красная)
        ctx.fillStyle = '#E74C3C';
        ctx.beginPath();
        ctx.arc(0, -4, 12, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(-12, -4, 20, 4); // Козырек
        // Глаза (крестики при проигрыше)
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        if (isGameOver) {
            ctx.beginPath(); ctx.moveTo(3, -1); ctx.lineTo(7, 3); ctx.moveTo(7, -1); ctx.lineTo(3, 3); ctx.stroke();
        } else {
            ctx.fillStyle = '#000';
            ctx.beginPath(); ctx.arc(5, 0, 2, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();

        // Колеса (с протектором)
        [car.wheelA, car.wheelB].forEach(wheel => {
            ctx.save();
            ctx.translate(wheel.position.x, wheel.position.y);
            ctx.rotate(wheel.angle);
            // Шина
            ctx.fillStyle = '#111';
            ctx.beginPath();
            ctx.arc(0, 0, 22, 0, Math.PI * 2);
            ctx.fill();
            // Протектор
            ctx.strokeStyle = '#333';
            ctx.lineWidth = 4;
            for(let i=0; i<8; i++) {
                ctx.beginPath();
                ctx.moveTo(Math.cos(i*Math.PI/4)*18, Math.sin(i*Math.PI/4)*18);
                ctx.lineTo(Math.cos(i*Math.PI/4)*22, Math.sin(i*Math.PI/4)*22);
                ctx.stroke();
            }
            // Диск
            ctx.fillStyle = '#BDC3C7';
            ctx.beginPath();
            ctx.arc(0, 0, 10, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        });

        // Амортизаторы (пружины)
        [car.wheelA, car.wheelB].forEach((wheel, i) => {
            const px = car.body.position.x + (i === 0 ? -35 : 35);
            const py = car.body.position.y + 20;
            ctx.beginPath();
            ctx.strokeStyle = '#777';
            ctx.lineWidth = 3;
            ctx.moveTo(px, py);
            ctx.lineTo(wheel.position.x, wheel.position.y);
            ctx.stroke();
        });
    }
    ctx.restore();

    requestAnimationFrame(gameLoop);
}

// --- UI Логика ---
function startGame() {
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    document.getElementById('controls').classList.remove('hidden');
    
    fuel = 100; distance = 0; isGameOver = false;
    stats = { dist: 0, coins: 0 };
    
    initPhysics();
    createCar();
    
    if (!gameInterval) gameInterval = requestAnimationFrame(gameLoop);
}

function endGame(reason) {
    isGameOver = true;
    document.getElementById('controls').classList.add('hidden');
    document.getElementById('game-over').classList.remove('hidden');
    
    // Меняем заголовок в зависимости от причины
    const title = document.querySelector('#game-over h2');
    if (title) title.innerText = reason === "DRIVER DOWN" ? "ВОДИТЕЛЬ ПОВЕРЖЕН" : "БЕНЗИН ЗАКОНЧИЛСЯ";

    document.getElementById('end-dist').innerText = distance;
    document.getElementById('end-coins').innerText = stats.coins;
    
    coins += stats.coins;
    localStorage.setItem('hcr_coins', coins);
    document.getElementById('menu-coins').innerText = coins;
}

document.getElementById('btn-play').onclick = startGame;
document.getElementById('btn-restart').onclick = () => {
    document.getElementById('game-over').classList.add('hidden');
    document.getElementById('main-menu').classList.remove('hidden');
};