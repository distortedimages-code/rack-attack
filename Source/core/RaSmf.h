#pragma once
// The sequence as a Standard MIDI File, to drop into a DAW: what the sequencer sends to the
// unit, written down. One track per sound, its notes on the unit's channel (or its tuned
// channel in notes mode), and its parameter locks as the SysEx the unit takes (it has no CC
// for its sound settings). The file holds one whole loop: until every track and every
// condition (1:4...) comes back to its start together, on a whole number of bars.

#include "RaSeq.h"
#include "RaSysex.h"

#include <array>
#include <string>

namespace ra::seq
{
struct SmfOptions
{
    std::uint8_t device = 0x7F;               // the unit's SysEx ID, in the locks
    double tempo = 120.0;
    std::string name;                         // the first track's name (the kit's)
    std::array<std::string, numTracks> trackNames {};   // "01 KICK"...; empty: "SON 01"
    int maxBars = 64;                         // a longer loop is cut there
    int ticksPerQuarter = 960;
    double leadMs = 4.2;                      // each lock this long before the next message, as on the cable
};

struct SmfResult
{
    Bytes file;                               // empty: nothing to play
    double bars = 0.0;                        // the length written
    int tracks = 0;                           // sounds with notes
    int notes = 0, locks = 0;
    bool cut = false;                         // the loop was longer than maxBars
};

// The loop length in quarter notes (before rounding to bars and the cap), 0 when nothing plays.
double loopQuarters (const Pattern&);

SmfResult exportSmf (const Pattern&, const Context&, const SmfOptions&);
}
