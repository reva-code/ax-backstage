import { ReactNode, useEffect, useState } from 'react';
import { Box, IconButton, Paper, Tooltip, useTheme } from '@material-ui/core';
import FullscreenIcon from '@material-ui/icons/Fullscreen';
import FullscreenExitIcon from '@material-ui/icons/FullscreenExit';
import type { Core } from 'cytoscape';

/** Height available to a graph when the panel fills the window (window minus toolbar/legend rows). */
function fullHeight(reserved: number) {
  return Math.max(400, (typeof window !== 'undefined' ? window.innerHeight : 900) - reserved);
}

/**
 * A panel that can expand to fill the whole browser window. `children` gets the current state and the
 * height the graph should use. Cytoscape is told to resize and re-fit after every toggle.
 */
export function Expandable({
  children, normalHeight, reserved = 150, cyRef, onToggle,
}: {
  children: (expanded: boolean, height: number, toggle: ReactNode) => ReactNode;
  normalHeight: number;
  reserved?: number;
  cyRef?: React.MutableRefObject<Core | null>;
  onToggle?: (expanded: boolean) => void;
}) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState(normalHeight);

  useEffect(() => {
    const update = () => setHeight(expanded ? fullHeight(reserved) : normalHeight);
    update();
    if (!expanded) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false); };
    window.addEventListener('resize', update);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [expanded, normalHeight, reserved]);

  useEffect(() => {
    onToggle?.(expanded);
    const t = setTimeout(() => {
      const cy = cyRef?.current;
      if (cy) {
        cy.resize();
        cy.fit(undefined, expanded ? 50 : 30);
      }
    }, 60);
    return () => clearTimeout(t);
  }, [expanded, height, cyRef, onToggle]);

  const toggle = (
    <Tooltip title={expanded ? 'Exit full screen (Esc)' : 'Full screen'}>
      <IconButton size="small" onClick={() => setExpanded(x => !x)} aria-label={expanded ? 'exit full screen' : 'full screen'}>
        {expanded ? <FullscreenExitIcon /> : <FullscreenIcon />}
      </IconButton>
    </Tooltip>
  );

  return (
    <Paper variant="outlined" square={expanded}
      style={expanded ? {
        position: 'fixed', inset: 0, zIndex: theme.zIndex.modal, background: theme.palette.background.default,
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      } : undefined}>
      <Box flex={expanded ? 1 : undefined} display="flex" flexDirection="column">
        {children(expanded, height, toggle)}
      </Box>
    </Paper>
  );
}
