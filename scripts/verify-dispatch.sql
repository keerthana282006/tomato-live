-- Run with: docker compose exec postgres psql -U postgres -d tomato_live -f /path/to/verify-dispatch.sql
-- Active duplicate assignments must return zero rows.
SELECT order_id, COUNT(*) AS active_assignments
FROM assignments
WHERE status = 'ACTIVE'
GROUP BY order_id
HAVING COUNT(*) > 1;

-- Rider capacity violations must return zero rows.
SELECT id, capacity, active_count
FROM riders
WHERE active_count < 0 OR active_count > capacity;

-- Active reservations should equal active assignments plus pending offers.
SELECT r.id,
       r.active_count,
       COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'ACTIVE') AS active_assignments,
       COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'PENDING') AS pending_offers
FROM riders r
LEFT JOIN assignments a ON a.rider_id = r.id
LEFT JOIN offers o ON o.rider_id = r.id
GROUP BY r.id, r.active_count
HAVING r.active_count <>
       COUNT(DISTINCT a.id) FILTER (WHERE a.status = 'ACTIVE') +
       COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'PENDING');
