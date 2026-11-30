"""Which folders Discern offers when DISCERN_MUSIC_DIRS isn't set: the ones mounted into it."""

from pathlib import Path

from discern.settings import Settings, mounted_folders

MOUNTS = """overlay / overlay rw,relatime 0 0
proc /proc proc rw,nosuid 0 0
tmpfs /dev tmpfs rw 0 0
/dev/sda1 /config ext4 rw 0 0
nfs:/export /mnt/NFSUSB-4 nfs4 rw 0 0
/dev/sdb1 /music ext4 rw 0 0
/dev/sdb1 /music/NAS ext4 rw 0 0
/dev/sdc1 /mnt/Old\\040Rips ext4 rw 0 0
/dev/sda1 /etc/hosts ext4 rw 0 0
/dev/sda1 /etc/resolv.conf ext4 rw 0 0
"""


def test_mounted_folders_are_offered():
    dirs = mounted_folders(MOUNTS, Path("/config"))
    assert dirs == (Path("/mnt/NFSUSB-4"), Path("/mnt/Old Rips"), Path("/music"))


def test_explicit_list_wins(tmp_path):
    s = Settings.from_env({"DISCERN_MUSIC_DIRS": f"{tmp_path}/a:{tmp_path}/b", "DISCERN_CONFIG_DIR": str(tmp_path / "c")})
    assert s.music_dirs == ((tmp_path / "a").resolve(), (tmp_path / "b").resolve())
