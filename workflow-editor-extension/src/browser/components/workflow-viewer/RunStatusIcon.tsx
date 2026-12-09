import React from 'react';
import { CircularProgress } from '@mui/material';
import HourglassTopSharpIcon from '@mui/icons-material/HourglassTopSharp';
import ChecklistRtlSharpIcon from '@mui/icons-material/ChecklistRtlSharp';
import ClearSharpIcon from '@mui/icons-material/ClearSharp';
import QuestionMarkSharpIcon from '@mui/icons-material/QuestionMarkSharp';
import CancelIcon from '@mui/icons-material/Cancel';
import PowerSettingsNewIcon from '@mui/icons-material/PowerSettingsNew';
import { hourglass } from 'ldrs';
import { useMUIThemeStore } from '../../store/MUIThemeStore';

hourglass.register();

/** The icon for the status of a run, shared by the run viewer and the editor's run panel. */
export default function RunStatusIcon({ status }: { status: string }) {
    const [theme] = useMUIThemeStore((state) => ([state.theme]));
    switch (status) {
        case 'PENDING': return <HourglassTopSharpIcon fontSize='small' color="warning" />;
        case 'RUNNING': return <CircularProgress size={20} color="info" />;
        case 'FINISHED': return <ChecklistRtlSharpIcon fontSize='small' color="success" />;
        case 'FAILED': return <ClearSharpIcon fontSize='small' color="error" />;
        case 'UPLOADING_RESULTS':
            return <l-hourglass color={theme.palette.primary.readable ?? theme.palette.primary.main} />;
        case 'CANCELLING':
        case 'TERMINATING': return <CircularProgress size={20} color="warning" />;
        case 'CANCELLED': return <CancelIcon fontSize='small' color="disabled" />;
        case 'TERMINATED': return <PowerSettingsNewIcon fontSize='small' color="disabled" />;
        default: return <QuestionMarkSharpIcon fontSize='small' color="warning" />;
    }
}
