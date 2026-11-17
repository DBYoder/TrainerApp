import pytest

from cadence_device import ftms


def test_target_power_encoding():
    assert ftms.encode_target_power(200) == bytes([0x05, 0xC8, 0x00])
    assert ftms.encode_target_power(300) == bytes([0x05, 0x2C, 0x01])


def test_target_power_out_of_range():
    with pytest.raises(ValueError):
        ftms.encode_target_power(40000)


def test_sim_params_encoding():
    # grade 5.00 % -> 500, crr 0.004 -> 40, cw 0.51 -> 51, wind 0
    assert ftms.encode_sim_params(5.0) == bytes([0x11, 0, 0, 0xF4, 0x01, 40, 51])
    # negative grade is signed
    assert ftms.encode_sim_params(-2.0)[3:5] == (-200).to_bytes(2, "little", signed=True)


def test_control_response():
    assert ftms.decode_control_response(bytes([0x80, 0x05, 0x01])) == (0x05, 0x01)
    with pytest.raises(ftms.FtmsError):
        ftms.decode_control_response(bytes([0x01, 0x02]))


def test_bike_data_speed_cadence_power():
    # flags: cadence (0x04) + power (0x40); speed present since bit0 == 0
    flags = 0x0044
    data = flags.to_bytes(2, "little")
    data += (3050).to_bytes(2, "little")  # 30.50 km/h
    data += (180).to_bytes(2, "little")  # 90.0 rpm
    data += (215).to_bytes(2, "little", signed=True)  # 215 W
    d = ftms.decode_bike_data(data)
    assert d.speed_kmh == pytest.approx(30.5)
    assert d.cadence_rpm == pytest.approx(90.0)
    assert d.power_w == 215


def test_bike_data_skips_unused_fields():
    # speed + avg speed + distance + power + HR
    flags = 0x0002 | 0x0010 | 0x0040 | 0x0200
    data = flags.to_bytes(2, "little")
    data += (2000).to_bytes(2, "little")  # speed
    data += (2100).to_bytes(2, "little")  # avg speed (skipped)
    data += bytes([1, 2, 3])  # distance (skipped)
    data += (150).to_bytes(2, "little", signed=True)  # power
    data += bytes([142])  # HR
    d = ftms.decode_bike_data(data)
    assert d.power_w == 150 and d.heart_rate == 142 and d.cadence_rpm is None


def test_bike_data_truncated():
    with pytest.raises(ftms.FtmsError):
        ftms.decode_bike_data((0x0040).to_bytes(2, "little") + b"\x01")
