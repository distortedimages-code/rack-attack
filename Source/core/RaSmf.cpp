#include "RaSmf.h"

#include <algorithm>
#include <cmath>
#include <deque>
#include <map>
#include <numeric>

namespace ra::seq
{
namespace
{
    // lengths counted in 1/24 of a quarter note: every step division is a whole number of them
    constexpr std::int64_t unitsPerQuarter = 24, unitsPerBar = 4 * unitsPerQuarter;
    constexpr std::int64_t tooLong = 1'000'000'000;

    std::int64_t stepUnits (Division d)
    {
        switch (d)
        {
            case Division::thirtySecond:      return 3;
            case Division::sixteenth:         return 6;
            case Division::eighth:            return 12;
            case Division::quarter:           return 24;
            case Division::sixteenthTriplet:  return 4;
            case Division::eighthTriplet:     return 8;
        }
        return 6;
    }

    std::int64_t lcmCapped (std::int64_t a, std::int64_t b)
    {
        if (a == 0) return b;
        if (b == 0) return a;
        const auto l = a / std::gcd (a, b) * b;
        return std::min (l, tooLong);
    }

    // the loop in units, 0 when no track plays
    std::int64_t loopUnits (const Pattern& p)
    {
        std::int64_t total = 0;
        for (int t = 0; t < numTracks; ++t)
        {
            if (! p.audible (t))
                continue;
            const auto& tr = p.tracks[(size_t) t];
            const int length = std::max (1, tr.activeLength());
            const auto trigs = tr.trigs();
            bool any = false;
            std::int64_t conditions = 1;
            for (int i = 0; i < length && i < (int) trigs.size(); ++i)
                if (trigs[(size_t) i])
                {
                    any = true;
                    if (tr.steps[(size_t) i].condB > 0)
                        conditions = lcmCapped (conditions, tr.steps[(size_t) i].condB);
                }
            if (! any)
                continue;
            // the swing moves every other step: with an odd length, it comes back after two turns
            const std::int64_t swingTurns = (p.swing > 50 && length % 2 == 1) ? 2 : 1;
            total = lcmCapped (total, std::min (tooLong, (std::int64_t) length * stepUnits (tr.division) * swingTurns * conditions));
        }
        return total;
    }

    void putVlq (Bytes& out, std::uint32_t v)
    {
        std::uint8_t buf[5];
        int n = 0;
        buf[n++] = (std::uint8_t) (v & 0x7F);
        while ((v >>= 7) != 0)
            buf[n++] = (std::uint8_t) (0x80 | (v & 0x7F));
        while (n > 0)
            out.push_back (buf[--n]);
    }

    void put32 (Bytes& out, std::uint32_t v)
    {
        for (int s = 24; s >= 0; s -= 8)
            out.push_back ((std::uint8_t) (v >> s));
    }

    struct TimedBytes
    {
        std::int64_t tick;
        Bytes bytes;                          // status and data, or FF meta, or F0 + length + data
    };

    Bytes meta (std::uint8_t type, const Bytes& data)
    {
        Bytes m { 0xFF, type };
        putVlq (m, (std::uint32_t) data.size());
        m.insert (m.end(), data.begin(), data.end());
        return m;
    }

    // names in plain ASCII: MIDI files have no agreed text encoding, and DAWs read accents differently
    Bytes text (const std::string& s)
    {
        static const char* const latin1 = // U+00C0 .. U+00FF
            "AAAAAAACEEEEIIII" "DNOOOOOxOUUUUYTs" "aaaaaaaceeeeiiii" "dnooooo/ouuuuyty";
        Bytes out;
        for (size_t i = 0; i < s.size();)
        {
            const auto c = (std::uint8_t) s[i];
            std::uint32_t cp = c;
            size_t n = 1;
            if (c >= 0xC0 && c < 0xE0 && i + 1 < s.size())       { cp = ((c & 0x1Fu) << 6) | ((std::uint8_t) s[i + 1] & 0x3Fu); n = 2; }
            else if (c >= 0xE0 && c < 0xF0 && i + 2 < s.size())  { cp = 0xFFFF; n = 3; }
            else if (c >= 0xF0)                                   { cp = 0xFFFF; n = 4; }
            i += n;
            if (cp < 0x80)
                out.push_back ((std::uint8_t) cp);
            else if (cp >= 0xC0 && cp <= 0xFF)
                out.push_back ((std::uint8_t) latin1[cp - 0xC0]);
            else if (cp == 0x152 || cp == 0x153)
            {
                out.push_back (cp == 0x152 ? 'O' : 'o');
                out.push_back (cp == 0x152 ? 'E' : 'e');
            }
            else if (cp != 0xA0 && cp >= 0xA0 && cp < 0xC0)
                continue;
            else
                out.push_back (cp == 0xA0 ? ' ' : '_');
        }
        return out;
    }

    void writeTrack (Bytes& file, std::vector<TimedBytes> events, std::int64_t endTick)
    {
        Bytes body;
        std::int64_t now = 0;
        for (auto& e : events)
        {
            const auto at = std::max (now, e.tick);
            putVlq (body, (std::uint32_t) (at - now));
            body.insert (body.end(), e.bytes.begin(), e.bytes.end());
            now = at;
        }
        putVlq (body, (std::uint32_t) std::max<std::int64_t> (0, endTick - now));
        body.insert (body.end(), { 0xFF, 0x2F, 0x00 });
        file.insert (file.end(), { 'M', 'T', 'r', 'k' });
        put32 (file, (std::uint32_t) body.size());
        file.insert (file.end(), body.begin(), body.end());
    }
}

double loopQuarters (const Pattern& p)
{
    return (double) loopUnits (p) / (double) unitsPerQuarter;
}

SmfResult exportSmf (const Pattern& p, const Context& ctx, const SmfOptions& o)
{
    SmfResult r;
    auto units = loopUnits (p);
    if (units <= 0)
        return r;
    units = lcmCapped (units, unitsPerBar);
    const auto cap = (std::int64_t) std::max (1, o.maxBars) * unitsPerBar;
    if (units > cap)
    {
        units = cap;
        r.cut = true;
    }
    const double loop = (double) units / (double) unitsPerQuarter;     // quarter notes
    const double tempo = std::max (20.0, std::min (300.0, o.tempo));
    const double lead = o.leadMs / (60000.0 / tempo);

    // Two turns played, the second kept: it starts with what the first one left (a lock to put back),
    // and a step pulled early (micro timing) at the top of the loop comes at its end, where a DAW
    // looping the region plays it.
    Player player (1);
    std::vector<Event> events;
    for (double from = 0.0; from < 2.0 * loop; from += 4.0)
        player.render (p, ctx, 0.0, std::min (2.0 * loop, from + 4.0), lead, events);
    player.stop (ctx, 2.0 * loop, events);
    std::stable_sort (events.begin(), events.end(), [] (const Event& a, const Event& b) { return a.ppq < b.ppq; });

    const auto tpq = std::max (24, o.ticksPerQuarter);
    auto tick = [&] (double ppq) { return (std::int64_t) std::llround (std::max (0.0, std::min (loop, ppq - loop)) * tpq); };

    std::array<std::vector<TimedBytes>, numTracks> tracks;
    std::array<std::vector<Event>, numTracks> pending;          // locks waiting for their note
    struct Open { bool kept; int track; };
    std::map<int, std::deque<Open>> open;                       // channel * 128 + note

    for (auto& e : events)
    {
        const int t = std::max (0, std::min (numTracks - 1, e.track));
        switch (e.kind)
        {
            case Event::Kind::parameter:
                pending[(size_t) t].push_back (e);
                break;

            case Event::Kind::noteOn:
            {
                const bool kept = e.ppq >= loop - 1e-9 && e.ppq < 2.0 * loop - 1e-9;
                if (kept)
                {
                    for (auto& l : pending[(size_t) t])
                    {
                        auto sx = soundParameter (o.device, l.track, l.address, l.value);
                        Bytes b { 0xF0 };
                        putVlq (b, (std::uint32_t) sx.size() - 1);
                        b.insert (b.end(), sx.begin() + 1, sx.end());
                        tracks[(size_t) t].push_back ({ tick (l.ppq), std::move (b) });
                        ++r.locks;
                    }
                    tracks[(size_t) t].push_back ({ tick (e.ppq), { (std::uint8_t) (0x90 | ((e.channel - 1) & 0x0F)),
                                                                   (std::uint8_t) (e.note & 0x7F), (std::uint8_t) (e.velocity & 0x7F) } });
                    ++r.notes;
                }
                pending[(size_t) t].clear();
                open[e.channel * 128 + e.note].push_back ({ kept, t });
                break;
            }

            case Event::Kind::noteOff:
            {
                auto& q = open[e.channel * 128 + e.note];
                if (q.empty())
                    break;
                const auto o2 = q.front();
                q.pop_front();
                if (o2.kept)
                    tracks[(size_t) o2.track].push_back ({ tick (e.ppq), { (std::uint8_t) (0x80 | ((e.channel - 1) & 0x0F)),
                                                                          (std::uint8_t) (e.note & 0x7F), 0x40 } });
                break;
            }
        }
    }
    // the locks put back at the end (the kit as it was), on the tracks that play
    for (int t = 0; t < numTracks; ++t)
        if (! tracks[(size_t) t].empty())
            for (auto& l : pending[(size_t) t])
                if (l.ppq >= 2.0 * loop - 1e-9)
                {
                    auto sx = soundParameter (o.device, l.track, l.address, l.value);
                    Bytes b { 0xF0 };
                    putVlq (b, (std::uint32_t) sx.size() - 1);
                    b.insert (b.end(), sx.begin() + 1, sx.end());
                    tracks[(size_t) t].push_back ({ (std::int64_t) std::llround (loop * tpq), std::move (b) });
                }

    std::vector<int> used;
    for (int t = 0; t < numTracks; ++t)
        if (! tracks[(size_t) t].empty())
            used.push_back (t);
    if (used.empty())
        return r;

    const auto endTick = (std::int64_t) std::llround (loop * tpq);
    Bytes file { 'M', 'T', 'h', 'd', 0, 0, 0, 6, 0, 1 };
    file.push_back ((std::uint8_t) ((used.size() + 1) >> 8));
    file.push_back ((std::uint8_t) ((used.size() + 1) & 0xFF));
    file.push_back ((std::uint8_t) (tpq >> 8));
    file.push_back ((std::uint8_t) (tpq & 0xFF));

    // the conductor: name, tempo, 4/4
    {
        const auto us = (std::uint32_t) std::llround (60'000'000.0 / tempo);
        std::vector<TimedBytes> head;
        head.push_back ({ 0, meta (0x03, text (o.name.empty() ? std::string ("RackAttack") : o.name)) });
        head.push_back ({ 0, meta (0x51, { (std::uint8_t) (us >> 16), (std::uint8_t) (us >> 8), (std::uint8_t) us }) });
        head.push_back ({ 0, meta (0x58, { 4, 2, 24, 8 }) });
        writeTrack (file, std::move (head), endTick);
    }
    for (auto t : used)
    {
        auto name = o.trackNames[(size_t) t];
        if (name.empty())
            name = std::string ("SON ") + (t < 9 ? "0" : "") + std::to_string (t + 1);
        auto list = std::move (tracks[(size_t) t]);
        std::stable_sort (list.begin(), list.end(), [] (const TimedBytes& a, const TimedBytes& b) { return a.tick < b.tick; });
        list.insert (list.begin(), { 0, meta (0x03, text (name)) });
        writeTrack (file, std::move (list), endTick);
    }

    r.file = std::move (file);
    r.bars = loop / 4.0;
    r.tracks = (int) used.size();
    return r;
}
}
