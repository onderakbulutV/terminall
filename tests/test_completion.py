from terminall.completion import common_prefix, complete, display_name


def test_completes_command_names():
    assert complete("/cr", "/") == ["/create terminal-session", "/create claude-session"]
    assert common_prefix(complete("/cr", "/")) == "/create "
    assert complete("/cl", "/") == ["/close"]
    assert complete("cl", "/") == ["/close"]          # the leading slash is optional
    assert complete("/close", "/") == []               # nothing to add
    assert complete("/zzz", "/") == []


def test_completes_folders_shell_style(tmp_path):
    for name in ("alpha", "alps", "My Projects", ".hidden"):
        (tmp_path / name).mkdir()
    (tmp_path / "afile.txt").write_text("")
    head = "/create terminal-session "
    assert complete(head + "al", str(tmp_path)) == [head + "alpha/", head + "alps/"]
    assert complete(head + "My", str(tmp_path)) == [head + "My\\ Projects/"]   # spaces escaped for parsing
    assert complete(head + ".h", str(tmp_path)) == [head + ".hidden/"]         # hidden only when asked for
    assert complete(head + f"{tmp_path}/My", "/") == [head + f"{tmp_path}/My\\ Projects/".replace(" ", "\\ ", 0)]
    assert complete(head + "x --name ", str(tmp_path)) == []                   # past the folder argument


def test_menu_shows_short_names():
    assert display_name("/create terminal-session ~/My\\ Projects/") == "My Projects/"
    assert display_name("/close") == "/close"
