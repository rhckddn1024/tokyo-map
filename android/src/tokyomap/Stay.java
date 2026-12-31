package tokyomap;

/** 머문 곳을 가려내는 계산. 기준과 순서는 app/stay.js와 똑같이 유지한다. */
final class Stay {
    static final double NEAR = 120, ROUGH = 150;
    static final long MINUTE = 60_000, MINUTES = 20 * MINUTE, GAP = 180 * MINUTE, EVERY = 10 * MINUTE;

    String id;
    double lat, lng;
    int n;
    long start, last, sent;
    boolean away;

    /** 서버로 보낼 기록 한 건 */
    static final class Visit {
        final String id;
        final long start, end;
        final double lat, lng;
        Visit(Stay stay) { id = stay.id; start = stay.start; end = stay.last; lat = stay.lat; lng = stay.lng; }
    }

    static final class Result {
        final Stay state;
        final Visit visit;
        Result(Stay state, Visit visit) { this.state = state; this.visit = visit; }
    }

    static double meters(double aLat, double aLng, double bLat, double bLng) {
        double rad = Math.PI / 180;
        return Math.hypot((bLng - aLng) * rad * Math.cos(aLat * rad), (bLat - aLat) * rad) * 6371000;
    }

    static Result step(Stay state, long t, double lat, double lng, double acc, String newId) {
        if (acc > ROUGH) return new Result(state, null);
        Stay fresh = new Stay();
        fresh.id = newId; fresh.lat = lat; fresh.lng = lng; fresh.n = 1; fresh.start = t; fresh.last = t;
        if (state == null) return new Result(fresh, null);
        boolean finished = state.last - state.start >= MINUTES && state.sent < state.last;
        if (t - state.last > GAP) return new Result(fresh, finished ? new Visit(state) : null);
        if (meters(state.lat, state.lng, lat, lng) > NEAR) {
            if (!state.away && t - state.last < 10 * MINUTE) {
                state.away = true;
                return new Result(state, null);
            }
            return new Result(fresh, finished ? new Visit(state) : null);
        }
        state.n = Math.min(state.n + 1, 20);
        state.lat += (lat - state.lat) / state.n;
        state.lng += (lng - state.lng) / state.n;
        state.last = t;
        state.away = false;
        if (state.last - state.start >= MINUTES && state.last - state.sent >= EVERY) {
            state.sent = state.last;
            return new Result(state, new Visit(state));
        }
        return new Result(state, null);
    }
}
