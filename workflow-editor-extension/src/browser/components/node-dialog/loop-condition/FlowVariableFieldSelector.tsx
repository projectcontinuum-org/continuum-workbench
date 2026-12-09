/**
 * Variable picker of the loop condition builder: a drop-down of the known flow variables (with type and last known
 * value) that also accepts any typed name, because flow variables are runtime values the editor cannot fully know.
 */

import * as React from 'react';
import { Autocomplete, Box, TextField, Typography } from '@mui/material';

interface VariableOption {
    name: string;
    description?: string;
}

interface FlowVariableFieldSelectorProps {
    options?: ReadonlyArray<VariableOption>;
    value?: string;
    disabled?: boolean;
    handleOnChange: (value: string) => void;
}

export function FlowVariableFieldSelector({ options = [], value = '', disabled, handleOnChange }: FlowVariableFieldSelectorProps) {
    const names = React.useMemo(() => options.filter((option) => option.name !== '').map((option) => option.name), [options]);
    const describe = (name: string) => options.find((option) => option.name === name)?.description;
    const [typed, setTyped] = React.useState(value);
    React.useEffect(() => setTyped(value), [value]);

    const commit = (name: string) => {
        const trimmed = name.trim();
        if (trimmed !== value) handleOnChange(trimmed);
    };

    return (
        <Autocomplete
            freeSolo
            size="small"
            disabled={disabled}
            options={names}
            value={value}
            inputValue={typed}
            onInputChange={(_event, text) => setTyped(text)}
            onChange={(_event, selected) => commit(typeof selected === 'string' ? selected : '')}
            onBlur={() => commit(typed)}
            sx={{ minWidth: 200 }}
            // The list opens in a portal on the page body (above the dialog, so the dialog body cannot cut it). It is wider
            // than the input, capped to the viewport, and scrolls sideways instead of clipping long names.
            slotProps={{
                popper: {
                    placement: 'bottom-start',
                    sx: { width: 'fit-content !important', minWidth: 320, maxWidth: 'calc(100vw - 32px)', zIndex: (theme) => theme.zIndex.modal + 100 },
                },
            }}
            ListboxProps={{
                sx: {
                    overflowX: 'auto',
                    overflowY: 'auto',
                    '& li': { whiteSpace: 'nowrap', width: 'max-content', minWidth: '100%' },
                },
            }}
            renderOption={(optionProps, name) => (
                <Box component="li" {...optionProps} key={name} data-testid="loop-condition-variable-option">
                    <Box>
                        <Typography variant="body2">{name}</Typography>
                        {describe(name) && <Typography variant="caption" color="text.secondary">{describe(name)}</Typography>}
                    </Box>
                </Box>
            )}
            renderInput={(params) => (
                <TextField {...params} placeholder="Flow variable" inputProps={{ ...params.inputProps, title: typed, 'data-testid': 'loop-condition-variable-input' }} />
            )}
        />
    );
}
