"""Invented coordinates and radio examples for the local ZIP pilot."""

# Coordinates are synthetic east/north offsets in miles on a flat DFW-style map.
# ZIP labels select these fixture points and are never sent to a geocoder.
REPEATER_FIXTURE = {
    "origins": {"75201": [0, 0], "76102": [-30, 0], "75001": [0, 14], "00001": [0, 0]},
    "rows": [
        {"name": "SYNTH DFW EAST", "point": [3, 4], "band": "2m", "receive_hz": 146_123_000,
         "offset": "−0.600 MHz", "tone": "CTCSS 100.0 Hz"},
        {"name": "SYNTH DFW NORTH", "point": [0, 12], "band": "70cm", "receive_hz": 445_237_000,
         "offset": "+5.000 MHz", "tone": "DCS 023"},
        {"name": "SYNTH DFW WEST", "point": [-27, 4], "band": "2m", "receive_hz": 147_137_000,
         "offset": "−0.600 MHz", "tone": "CTCSS 123.0 Hz"},
        {"name": "SYNTH DFW SOUTH", "point": [-15, -20], "band": "70cm", "receive_hz": 446_137_000,
         "offset": "−5.000 MHz", "tone": "None"},
    ],
}
