use std::array::from_fn;

pub(super) type Point = [f32; 2];
pub(super) type Color = [f32; 3];

pub(super) fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

pub(super) fn mix_color(a: Color, b: Color, t: f32) -> Color {
    from_fn(|i| mix(a[i], b[i], t))
}

pub(super) fn tint(a: Color, b: Color) -> Color {
    from_fn(|i| a[i] * b[i])
}

pub(super) fn to_linear(color: Color) -> Color {
    color.map(|v| v.max(0.0).powf(2.2))
}

pub(super) fn to_display(color: Color) -> Color {
    color.map(|v| v.max(0.0).powf(1.0 / 2.2))
}

pub(super) fn dot(a: Point, b: Point) -> f32 {
    a[0] * b[0] + a[1] * b[1]
}

pub(super) fn length(v: Point) -> f32 {
    dot(v, v).sqrt()
}

pub(super) fn dot3(a: Color, b: Color) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub(super) fn unit(v: Color) -> Color {
    let scale = dot3(v, v).sqrt().recip();
    v.map(|x| x * scale)
}

pub(super) fn smooth(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
