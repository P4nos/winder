"""Serial link lifecycle: starting offline, reopening after power-up, losing the port."""

import re

import pytest
import serial

import src.winding as winding_module
from src.winding import MachineOfflineError, Wind

config_file = "tests/dev-24n22p-settings.yml"


class FakeSerial:
    """Stands in for the board: answers M<n>P position queries with 0.00."""

    instances = []

    def __init__(self, port, baudrate, timeout=None):
        self.port = port
        self.is_open = True
        self.written = []
        self._rx = []
        self.fail_writes = False
        FakeSerial.instances.append(self)

    def write(self, data):
        if self.fail_writes:
            raise OSError(5, "Input/output error")
        self.written.append(data.decode())
        m = re.fullmatch(r"M(\d)P\n", data.decode())
        if m:
            self._rx.append(f"M{m.group(1)}P0.00\n".encode())

    @property
    def in_waiting(self):
        return sum(len(line) for line in self._rx)

    def readline(self):
        return self._rx.pop(0) if self._rx else b""

    def reset_input_buffer(self):
        self._rx.clear()

    def close(self):
        self.is_open = False


def _unavailable(*args, **kwargs):
    raise serial.SerialException("could not open port: No such file or directory")


@pytest.fixture(autouse=True)
def fast_sleep(monkeypatch):
    monkeypatch.setattr(winding_module, "sleep", lambda seconds: None)
    FakeSerial.instances.clear()


def test_require_serial_raises_when_port_missing(monkeypatch):
    monkeypatch.setattr(serial, "Serial", _unavailable)
    with pytest.raises(serial.SerialException):
        Wind(config_file)


def test_starts_offline_and_rejects_commands(monkeypatch):
    monkeypatch.setattr(serial, "Serial", _unavailable)
    wind = Wind(config_file, require_serial=False)

    assert not wind.link_up
    assert "No such file" in wind.link_error
    with pytest.raises(MachineOfflineError):
        wind.move_motor(0, -5.0)
    with pytest.raises(MachineOfflineError):
        wind.get_motor_position(0)


def test_open_serial_initialises_board_and_resets_state(monkeypatch):
    monkeypatch.setattr(serial, "Serial", _unavailable)
    wind = Wind(config_file, require_serial=False)
    # Stale state from before a power cycle.
    wind.motor_positions = [1.0, 2.0, 3.0, 4.0]
    wind.m1_zero += 12.0
    wind.starts_at = 3

    monkeypatch.setattr(serial, "Serial", FakeSerial)
    wind.open_serial(verify=True)

    assert wind.link_up
    sent = FakeSerial.instances[-1].written
    assert [c[:3] for c in sent if "S" in c] == ["M0S", "M1S", "M2S"]  # PID re-sent
    assert {c.strip() for c in sent if c.endswith("P\n")} == {
        "M0P",
        "M1P",
        "M2P",
        "M3P",
    }
    assert wind.motor_positions == [0, 0, 0, 0]
    assert wind.m1_zero == wind.config.motor.M1.zero
    assert wind.starts_at == wind.config.winding.starts_at


def test_lost_port_raises_offline_error_and_close_is_safe(monkeypatch):
    monkeypatch.setattr(serial, "Serial", FakeSerial)
    wind = Wind(config_file)
    assert wind.link_up

    FakeSerial.instances[-1].fail_writes = True
    with pytest.raises(MachineOfflineError):
        wind.move_motor(1, 0.5)

    wind.close_serial()
    wind.close_serial()  # idempotent
    assert not wind.link_up
    with pytest.raises(MachineOfflineError):
        wind.estop()
