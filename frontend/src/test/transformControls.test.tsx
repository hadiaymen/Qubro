import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  TransformControls,
  type ModelTransform,
} from '../components/models/TransformControls';

function Harness({ disabled }: { disabled?: boolean }) {
  const [value, setValue] = useState<ModelTransform>({
    scale: { x: 1, y: 1, z: 1 },
    rotation: { x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
    uniformScale: true,
  });
  return (
    <div>
      <TransformControls value={value} onChange={setValue} disabled={disabled} />
      <output data-testid="value">{JSON.stringify(value)}</output>
    </div>
  );
}

function current(): ModelTransform {
  return JSON.parse(screen.getByTestId('value').textContent ?? '{}') as ModelTransform;
}

function input(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

describe('TransformControls (SPEC-V5 §2)', () => {
  it('uniform scale syncs all axes from any numeric input, decimals included', () => {
    render(<Harness />);
    fireEvent.change(input('Scale X'), { target: { value: '1.5' } });
    expect(current().scale).toEqual({ x: 1.5, y: 1.5, z: 1.5 });
    expect(input('Scale Y').value).toBe('1.5');
    expect(input('Scale Z').value).toBe('1.5');
  });

  it('non-uniform scale edits one axis only; toggling uniform on syncs to X', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('switch', { name: 'Uniform scale' }));
    expect(current().uniformScale).toBe(false);
    fireEvent.change(input('Scale Y'), { target: { value: '2.25' } });
    expect(current().scale).toEqual({ x: 1, y: 2.25, z: 1 });
    fireEvent.click(screen.getByRole('switch', { name: 'Uniform scale' }));
    expect(current().uniformScale).toBe(true);
    expect(current().scale).toEqual({ x: 1, y: 1, z: 1 });
  });

  it('rotation is in degrees and position accepts decimals', () => {
    render(<Harness />);
    fireEvent.change(input('Rotation X (°)'), { target: { value: '-12.5' } });
    fireEvent.change(input('Position Z'), { target: { value: '0.25' } });
    expect(current().rotation).toEqual({ x: -12.5, y: 0, z: 0 });
    expect(current().position).toEqual({ x: 0, y: 0, z: 0.25 });
  });

  it('rejects invalid values with a message and leaves the model unchanged', () => {
    render(<Harness />);
    fireEvent.change(input('Scale X'), { target: { value: '0' } });
    expect(screen.getByRole('alert').textContent).toMatch(/Scale X: Scale must be greater than 0/);
    expect(current().scale).toEqual({ x: 1, y: 1, z: 1 });
    expect(input('Scale X').getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(input('Rotation Y (°)'), { target: { value: 'abc' } });
    expect(screen.getByText(/is not a number/)).toBeTruthy();
    expect(current().rotation).toEqual({ x: 0, y: 0, z: 0 });

    fireEvent.change(input('Position X'), { target: { value: '500' } });
    expect(screen.getByText(/at most 100/)).toBeTruthy();
    expect(current().position).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('per-group reset and reset-all restore defaults', () => {
    render(<Harness />);
    fireEvent.change(input('Scale X'), { target: { value: '2' } });
    fireEvent.change(input('Rotation Z (°)'), { target: { value: '45' } });
    fireEvent.change(input('Position Y'), { target: { value: '-1.5' } });

    fireEvent.click(screen.getByRole('button', { name: 'Reset rotation' }));
    expect(current().rotation).toEqual({ x: 0, y: 0, z: 0 });
    expect(current().scale).toEqual({ x: 2, y: 2, z: 2 });
    expect(input('Rotation Z (°)').value).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    // Reset-all restores transform values and keeps the uniform toggle.
    expect(current()).toEqual({
      scale: { x: 1, y: 1, z: 1 },
      rotation: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: 0, z: 0 },
      uniformScale: true,
    });
  });

  it('slider keyboard input updates the value and numeric field', () => {
    render(<Harness />);
    const slider = screen.getByRole('slider', { name: 'Position X slider' });
    slider.focus();
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(current().position.x).toBeCloseTo(0.05, 5);
    expect(input('Position X').value).toBe('0.05');
  });

  it('disabled state disables inputs, sliders, switch and buttons', () => {
    render(<Harness disabled />);
    expect(input('Scale X').disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Reset all' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByRole('switch', { name: 'Uniform scale' }).getAttribute('data-disabled'),
    ).not.toBeNull();
  });
});
