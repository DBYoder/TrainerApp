from cadence_device.buttons import ButtonEdges, shift_direction


def test_edges():
    e = ButtonEdges()
    assert e.update([]) == ([], [])
    assert e.update(["a"]) == (["a"], [])
    assert e.update(["a"]) == ([], [])  # held: no new event
    assert e.update(["a", "shift_up_left"]) == (["shift_up_left"], [])
    assert e.update([]) == ([], ["a", "shift_up_left"])


def test_shift_direction():
    assert shift_direction("shift_up_right") == 1
    assert shift_direction("shift_down_left") == -1
    assert shift_direction("a") == 0
