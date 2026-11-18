"""Small reusable widgets and renderables."""
from __future__ import annotations

from rich.text import Text
from textual.widget import Widget
from textual.widgets import DataTable
from textual.widgets.data_table import ColumnKey

from .theme import BARS


class FittedTable(DataTable):
    """A DataTable that always fills its box exactly. One flexible column (FLEX_COLUMN) takes whatever
    width the others leave, so there is no dead space on the right; when the box is too narrow even
    for the other columns, the ones in DROP_ORDER are hidden first, so there is no horizontal scrollbar.

    Subclasses list their columns in COLUMNS and add rows with `self.row(cells)`, where `cells` maps
    every column key to its value; hidden columns are left out. When the visible columns change, the
    table is emptied and `columns_changed()` runs, so the subclass can rebuild its rows."""
    # The columns are fitted to the box, so a horizontal scrollbar would only ever be an empty row
    DEFAULT_CSS = "FittedTable { overflow-x: hidden; }"
    COLUMNS: list[tuple[str, str, int | None]] = []     # (label, key, fixed width or None for automatic)
    FLEX_COLUMN = ""
    FLEX_MIN = 12
    DROP_ORDER: tuple[str, ...] = ()

    def __init__(self, **kw):
        super().__init__(**kw)
        self.shown_columns = [key for _, key, _ in self.COLUMNS]
        self._widths: dict[str, int] = {}      # last measured width of each column, hidden ones too

    def on_mount(self) -> None:
        self._add_columns()

    def on_resize(self, _event) -> None:
        self.fit_columns()

    # DataTable measures new and changed cells lazily (when idle, or while rendering) in these two
    # methods; refit right after each, once the real widths are known. fit_columns only triggers
    # another measurement when a width actually changes, so this settles after one round.
    def _update_dimensions(self, new_rows) -> None:
        super()._update_dimensions(new_rows)
        self.call_later(self.fit_columns)

    def _update_column_widths(self, updated_cells) -> None:
        super()._update_column_widths(updated_cells)
        self.call_later(self.fit_columns)

    def row(self, cells: dict) -> list:
        return [cells[key] for key in self.shown_columns]

    def columns_changed(self) -> None:
        """Called after columns were hidden or shown; the table is empty at that point."""

    def _add_columns(self) -> None:
        for label, key, width in self.COLUMNS:
            if key in self.shown_columns:
                self.add_column(label, key=key, width=width)

    def fit_columns(self) -> None:
        if self.size.width <= 0 or ColumnKey(self.FLEX_COLUMN) not in self.columns:
            return
        width = self.size.width
        if self.row_count + (self.header_height if self.show_header else 0) > self.size.height:
            width -= self.styles.scrollbar_size_vertical   # rows overflow: leave room for the scrollbar
        for key, col in self.columns.items():
            # widths only grow (like DataTable's own): right after the columns are rebuilt the table
            # is empty and only headers are measured, which must not bring hidden columns back
            self._widths[key.value] = max(self._widths.get(key.value, 0), col.get_render_width(self))
        pad = 2 * self.cell_padding
        visible = [key for _, key, _ in self.COLUMNS]
        for key in self.DROP_ORDER:
            fixed = sum(self._widths.get(k, 10) for k in visible if k != self.FLEX_COLUMN)
            if fixed + self.FLEX_MIN + pad <= width:
                break
            visible.remove(key)
        if visible != self.shown_columns:
            self.shown_columns = visible
            self.clear(columns=True)
            self._add_columns()
            self.columns_changed()
            render = getattr(self.app, "render_all", None)
            if render:
                self.call_later(render)       # refill the rows now instead of on the next refresh
            return
        col = self.columns[ColumnKey(self.FLEX_COLUMN)]
        others = sum(c.get_render_width(self) for k, c in self.columns.items() if k != col.key)
        new = max(self.FLEX_MIN, width - others - pad)
        if col.width != new or col.auto_width:
            col.width, col.auto_width = new, False
            # DataTable has no public way to resize a column: mark its dimensions and render cache stale
            self._require_update_dimensions = True
            self._clear_caches()
            self.refresh()


class TextView(Widget):
    """Plain text area that repaints without triggering a layout pass (cheap to update often)."""
    DEFAULT_CSS = "TextView { height: 1fr; }"

    def __init__(self, **kw):
        super().__init__(**kw)
        self._text = Text("")

    def set(self, text: Text) -> None:
        if text != self._text:
            self._text = text
            self.refresh()

    def render(self) -> Text:
        return self._text


def sparkline(counts: list[int], color: str) -> Text:
    """Bar per bucket, scaled to the busiest one; the two newest buckets are bold."""
    mx = max(counts) or 1
    t = Text()
    for i, v in enumerate(counts):
        if v == 0:
            t.append("·", style="#30363d")
        else:
            t.append(BARS[min(len(BARS) - 1, int(v / mx * (len(BARS) - 1)))],
                     style=f"bold {color}" if i >= len(counts) - 2 else color)
    return t
