// M3 TODO: use Redis GEO for latest rider positions.
// Store last-seen timestamps; riders with no ping for 60 seconds are offline.
export async function updateRiderLocation(riderId, latitude, longitude) {
  throw new Error("Rider location service not implemented");
}
