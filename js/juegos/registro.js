// Catálogo de juegos. Cada uno se carga solo al entrar (import dinámico) para que el arranque sea ligero.
// La ficha (nombre, resumen) vive aquí para pintar el menú sin cargar el juego.
export const JUEGOS = [
  { id: 'pingpong', nombre: 'Ping pong', resumen: 'Mesa reglamentaria, efecto y rival con estilo propio', cargar: () => import('./pingpong/index.js') },
  { id: 'bolos', nombre: 'Bolos', resumen: 'Bolera con aceite en la pista, efecto de gancho y 10 frames', cargar: () => import('./bolos/index.js') },
  { id: 'boxeo', nombre: 'Boxeo', resumen: 'Rival que esquiva, bloquea, se cansa y se marca', cargar: () => import('./boxeo/index.js') },
  { id: 'basket', nombre: 'Baloncesto', resumen: 'Libres, bote y 21 contra un rival; canasta donde quieras en RM', cargar: () => import('./basket/index.js') },
  { id: 'minigolf', nombre: 'Minigolf', resumen: 'Recorridos procedurales; en RM se adaptan a tu salón', cargar: () => import('./minigolf/index.js') },
];
