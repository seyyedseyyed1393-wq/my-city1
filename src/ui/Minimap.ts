import { BUILDINGS, GRID_SIZE, TILE_SIZE } from '../data/catalog';
import type { PlacedBuilding, UnitTypeId } from '../types';

export interface MinimapUnitDot {
  x: number;
  z: number;
  unitType: UnitTypeId;
}

export class Minimap {
  private ctx: CanvasRenderingContext2D;
  private onPan: (gx: number, gz: number) => void;

  constructor(private canvas: HTMLCanvasElement, onPan: (gx: number, gz: number) => void) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Minimap 2D context unavailable');
    this.ctx = ctx;
    this.onPan = onPan;

    canvas.addEventListener('pointerdown', (e) => {
      const rect = canvas.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width;
      const nz = (e.clientY - rect.top) / rect.height;
      const gx = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(nx * GRID_SIZE)));
      const gz = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(nz * GRID_SIZE)));
      this.onPan(gx, gz);
    });
  }

  render(
    buildings: PlacedBuilding[],
    soldiers: MinimapUnitDot[],
    battleActive: boolean,
    cameraTarget: { x: number; z: number }
  ): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cell = w / GRID_SIZE;
    const ctx = this.ctx;

    // Background grass
    ctx.fillStyle = '#254a32';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < GRID_SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cell);
      ctx.lineTo(w, i * cell);
      ctx.stroke();
    }

    // River strip on right border
    ctx.fillStyle = '#1e7fb8';
    ctx.fillRect(w - 5, 0, 5, h);

    // Buildings
    for (const b of buildings) {
      if (b.hp <= 0) continue;
      const def = BUILDINGS[b.type];
      const size = def.footprint * cell;
      ctx.fillStyle = def.colorHex;
      ctx.fillRect(b.gx * cell + 1, b.gz * cell + 1, size - 2, size - 2);

      // Objective star on City Hall
      if (b.type === 'city_hall') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.gx * cell + 1.5, b.gz * cell + 1.5, size - 3, size - 3);
      }
      // Defense tower ring during battle
      if (battleActive && b.type === 'defense_tower') {
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc((b.gx + 0.5) * cell, (b.gz + 0.5) * cell, cell * 2.4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // Real-time moving soldiers on minimap
    const worldSpan = GRID_SIZE * TILE_SIZE;
    for (const s of soldiers) {
      const mx = ((s.x + worldSpan * 0.5) / worldSpan) * w;
      const mz = ((s.z + worldSpan * 0.5) / worldSpan) * h;
      ctx.fillStyle = s.unitType === 'drone' ? '#38bdf8' : s.unitType === 'tank' ? '#fbbf24' : '#ffffff';
      ctx.beginPath();
      ctx.arc(mx, mz, s.unitType === 'tank' ? 3.5 : 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // Camera viewport indicator
    const cx = ((cameraTarget.x + worldSpan * 0.5) / worldSpan) * w;
    const cz = ((cameraTarget.z + worldSpan * 0.5) / worldSpan) * h;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(cx - 12, cz - 10, 24, 20);
  }
}
