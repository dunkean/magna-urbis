// Tile pass "water-river": RiverTile::channel at every pixel (zero without capsules), for water-fresh.
void main() {
  riverChannelPack(riverChannel(bakeWorld(), bakeFootprint()), oRiver0, oRiver1);
}
