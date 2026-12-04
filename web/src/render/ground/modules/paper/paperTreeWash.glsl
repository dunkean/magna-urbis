// Foliage on the sheet takes a little of the paper through both the overhead brush and the upright artwork.
vec3 paperTreeWash(vec3 foliage, vec3 sheet) {
  return mix(foliage, sheet, 0.165);
}
